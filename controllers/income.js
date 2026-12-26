const { Types } = require('mongoose')
const Income = require('../models/income')
const Expense = require('../models/expense')
const User = require('../models/user')
const { roundToTwo } = require('../public/javascripts/pureFunctions')

const yearRange = (year) => ({
    $gte: new Date(Date.UTC(year, 0, 1)),
    $lt: new Date(Date.UTC(year + 1, 0, 1)),
})

// "2026-11" from a month input, as the first day of that month in UTC
const parseMonth = (value) => {
    const match = /^(\d{4})-(\d{2})$/.exec(value || '')
    if (!match) return null
    const month = +match[2]
    if (month < 1 || month > 12) return null
    return new Date(Date.UTC(+match[1], month - 1, 1))
}

// "2026-11" for a month input
module.exports.toMonthValue = (date = new Date()) =>
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`

const getMembers = (req) =>
    User.find({ household: req.session.household }).sort('username')

// The fields of the income form, checked. Returns { values } or { error }
const readIncomeForm = async (req) => {
    const amount = Math.round(parseFloat(req.body.amount) * 100) / 100
    if (!(amount > 0)) return { error: 'Znesek mora biti večji od 0.' }
    const month = parseMonth(req.body.month)
    if (!month) return { error: 'Mesec prejema ni pravilen.' }
    // Empty means the income is for the month it was received in
    const earnedMonth = req.body.earnedMonth
        ? parseMonth(req.body.earnedMonth)
        : month
    if (!earnedMonth) return { error: 'Mesec "Za mesec" ni pravilen.' }
    if (!Types.ObjectId.isValid(req.body.user)) {
        return { error: 'Izberi člana gospodinjstva.' }
    }
    // Only members of the own household can get an income
    const user = await User.findOne({
        _id: req.body.user,
        household: req.session.household,
    })
    if (!user) return { error: 'Izberi člana gospodinjstva.' }
    const description =
        (req.body.description || '').trim().slice(0, 100) || 'Plača'
    return {
        values: { user: user._id, amount, month, earnedMonth, description },
    }
}

// Month before the given one, e.g. November for a salary paid in December
module.exports.previousMonth = (date = new Date()) =>
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1))

// Month an income was earned for, older entries have only month
module.exports.earnedMonthOf = (income) => income.earnedMonth || income.month

module.exports.getIncomePage = async (req, year) => {
    const members = await getMembers(req)
    const incomes = await Income.find({
        household: req.session.household,
        month: yearRange(year),
    })
        .populate('user')
        .sort({ month: -1, inputDate: -1 })

    const years = await Income.aggregate([
        { $match: { household: new Types.ObjectId(req.session.household) } },
        { $group: { _id: { $year: '$month' } } },
    ])
    const availableYears = [
        ...new Set([new Date().getFullYear(), ...years.map((y) => y._id)]),
    ].sort((a, b) => b - a)

    const total = roundToTwo(
        incomes.reduce((sum, income) => sum + income.amount, 0),
    )

    // Per member: received in the year (what savings use) and earned for
    // the year (e.g. the yearly salary), which can be different incomes
    const earned = await Income.aggregate([
        {
            $match: {
                household: new Types.ObjectId(req.session.household),
                $expr: {
                    $eq: [
                        { $year: { $ifNull: ['$earnedMonth', '$month'] } },
                        year,
                    ],
                },
            },
        },
        { $group: { _id: '$user', sum: { $sum: '$amount' } } },
    ])
    const memberTotals = members
        .map((member) => ({
            member,
            received: roundToTwo(
                incomes
                    .filter((income) => income.user?.id === member.id)
                    .reduce((sum, income) => sum + income.amount, 0),
            ),
            earned: roundToTwo(
                earned.find(({ _id }) => member._id.equals(_id))?.sum || 0,
            ),
        }))
        .filter(({ received, earned }) => received || earned)

    return { members, incomes, availableYears, total, memberTotals }
}

module.exports.findIncome = async (req, id) => {
    if (!Types.ObjectId.isValid(id)) return null
    return Income.findOne({ _id: id, household: req.session.household })
}

module.exports.getMembers = getMembers

module.exports.createIncome = async (req) => {
    const { values, error } = await readIncomeForm(req)
    if (error) return { error }
    const income = new Income({ ...values, household: req.session.household })
    await income.save()
    return { income }
}

module.exports.updateIncome = async (req, id) => {
    const income = await module.exports.findIncome(req, id)
    if (!income) return { error: 'Iskanega prihodka ni moč najti!' }
    const { values, error } = await readIncomeForm(req)
    if (error) return { error, income }
    Object.assign(income, values)
    await income.save()
    return { income }
}

module.exports.deleteIncome = async (req, id) => {
    if (!Types.ObjectId.isValid(id)) return null
    return Income.findOneAndDelete({
        _id: id,
        household: req.session.household,
    })
}

// Income per month of a year for the report. share 'true' = the whole
// household, 'false' = only the logged in user
module.exports.getMonthlyIncome = async (req, { year, share }) => {
    const match = {
        household: new Types.ObjectId(req.session.household),
        month: yearRange(year),
    }
    if (share === 'false') match.user = new Types.ObjectId(req.session.usersID)

    const sums = await Income.aggregate([
        { $match: match },
        { $group: { _id: { $month: '$month' }, sum: { $sum: '$amount' } } },
    ])
    const months = new Array(12).fill(0)
    sums.forEach(({ _id, sum }) => (months[_id - 1] += sum))
    return months.map(roundToTwo)
}

// Everything spent per month of a year, to compare with the income.
// share 'true' = all expenses of the household, shared and personal.
// share 'false' = all expenses the logged in user paid, a shared expense
// split evenly among its payers like on the expenses page
module.exports.getMonthlySpending = async (req, { year, share }) => {
    const match = {
        household: new Types.ObjectId(req.session.household),
        payDate: yearRange(year),
    }
    const mine = share === 'false'
    if (mine) match.payers = new Types.ObjectId(req.session.usersID)

    const sums = await Expense.aggregate([
        { $match: match },
        {
            $group: {
                _id: { $month: '$payDate' },
                sum: {
                    $sum: mine
                        ? {
                              $divide: [
                                  '$cost',
                                  { $max: [1, { $size: '$payers' }] },
                              ],
                          }
                        : '$cost',
                },
            },
        },
    ])
    const months = new Array(12).fill(0)
    sums.forEach(({ _id, sum }) => (months[_id - 1] += sum))
    return months.map(roundToTwo)
}

// Income, everything spent and the savings of one month, for the expenses
// page. Same rules as the yearly report. Null when the range is not
// within one month
module.exports.getMonthSavings = async (req, { from, to, share }) => {
    const start = new Date(from)
    const end = new Date(to)
    if (isNaN(start) || isNaN(end)) return null
    const year = start.getUTCFullYear()
    const monthIndex = start.getUTCMonth()
    if (end.getUTCFullYear() !== year || end.getUTCMonth() !== monthIndex) {
        return null
    }
    share = share === 'false' ? 'false' : 'true'
    const income = (
        await module.exports.getMonthlyIncome(req, { year, share })
    )[monthIndex]
    const spending = (
        await module.exports.getMonthlySpending(req, { year, share })
    )[monthIndex]
    return {
        label: start.toLocaleDateString('sl-SI', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        }),
        year,
        income,
        spending,
        savings: roundToTwo(income - spending),
    }
}
