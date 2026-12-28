const { Types } = require('mongoose')
const Category = require('../models/category')
const Expense = require('../models/expense')
const { euro } = require('../utils/format')
const User = require('../models/user')
const {
    roundToTwo,
    groupExpensesByUser,
    groupExpensesByCategory,
    generateCategoryLabel,
    getLastMonthStartEndDate,
    getDayAfter,
} = require('../public/javascripts/pureFunctions')

module.exports.getAllCategoriesAndUsers = async (req, res) => {
    const categories = await Category.find({
        household: req.session.household,
        parentCategory: null,
    }).populate('subCategories')
    const users = await User.find({ household: req.session.household })
    return { categories, users }
}

module.exports.updateExpense = async (req, res) => {
    const { id } = req.params
    const expense = await Expense.findOneAndUpdate(
        { _id: id, household: req.session.household },
        {
            ...req.body.expense,
            household: req.session.household,
            shared: Boolean(req.body.expense.shared),
        },
    )
    if (!expense) {
        req.flash('error', 'Iskanega stroška ni moč najti!')
        return res.redirect('/expenses/new')
    }
    req.flash('success', 'Uspešno posodobljen strošek!')
    res.redirect(`/expenses/${expense._id}`)
}

module.exports.createExpense = async (req, res) => {
    let payers = req.body.expense.payers
    if (!req.body.expense.shared) {
        payers = req.session.usersID
    }
    if (typeof req.body.expense.payers === 'undefined') {
        return {
            message: 'Stroška brez plačnika ni možno vnesti!',
            type: 'error',
            ...req.body.expense,
        }
    }
    if (req.body.expense.shared === undefined && typeof payers !== 'string') {
        return {
            message: 'Osebni strošek ne mora imeti dveh plačnikov!',
            type: 'error',
            ...req.body.expense,
        }
    }

    const newExpense = new Expense({
        ...req.body.expense,
        household: req.session.household,
        payers: payers,
        shared: Boolean(req.body.expense.shared),
    })
    await newExpense.save()
    return {
        message: 'Strošek uspešno vnesen in shranjen',
        type: 'success',
        newExpense,
    }
}

module.exports.getExpensesForFilter = async (req, res, filter) => {
    const filterObject = {
        household: req.session.household,
        payDate: {
            $gte: new Date(filter.from),
            $lt: getDayAfter(filter.to),
        },
        shared: filter.share,
    }

    if (filter.share === 'false') {
        const currentUser = await User.find({
            username: req.session.passport.user,
            household: req.session.household,
        })
        filterObject.payers = currentUser
    }

    // Optional category filter (used by links from the yearly report),
    // a parent category also includes all of its subcategories
    if (filter.category && Types.ObjectId.isValid(filter.category)) {
        const category = await Category.findOne({
            _id: filter.category,
            household: req.session.household,
        }).populate(['subCategories', 'parentCategory'])
        if (category) {
            filterObject.category = {
                $in: [category._id, ...category.subCategories],
            }
            filter.categoryLabel = category.parentCategory
                ? `${category.parentCategory.name} - ${category.name}`
                : category.name
        }
    }

    const expenses = await Expense.find(filterObject)
        .sort({
            payDate: -1,
        })
        .populate({
            path: 'category',
            populate: {
                path: 'parentCategory',
            },
        })
        .populate('payers')

    await Promise.all(
        expenses.map(async (expense) => {
            expense.categoryLabel = await generateCategoryLabel(
                expense.category,
            )
        }),
    )

    let sum = expenses.reduce((sum, expense) => sum + expense.cost, 0)
    sum = roundToTwo(sum)
    const comparison = calculateComparison(req, expenses)
    return {
        expenses,
        sum,
        filter,
        comparison,
    }
}

module.exports.getSingleExpenseById = async (req, res) => {
    const expense = await Expense.findOne({
        _id: req.params.id,
        household: req.session.household,
    })
        .populate({
            path: 'category',
            populate: {
                path: 'parentCategory',
            },
        })
        .populate('payers')

    if (expense)
        expense.categoryLabel = await generateCategoryLabel(expense.category)

    return expense
}

module.exports.deleteExpense = async (req, res) => {
    const { id } = req.params
    const expense = await Expense.findOneAndDelete({
        _id: id,
        household: req.session.household,
    })
    if (!expense) {
        req.flash('error', 'Iskanega stroška ni moč najti!')
        return res.redirect('/expenses')
    }
    req.flash('success', 'Uspešno izbrisan strošek!')
    res.redirect('/expenses')
}

const calculateComparison = (req, expenses) => {
    const expensesByUser = groupExpensesByUser(expenses)
    const expensesByCategory = groupExpensesByCategory(expenses)
    let message = ''

    // če so users prazni pomeni, da nimamo izračuna, ker ni stroškov
    if (expensesByUser.length !== 0) {
        const totalExpenses = expensesByUser.reduce(
            (sum, user) => (sum += user.sumOfPayments),
            0,
        )

        // Note - this should be divided by `expensesByUser.length` if we want
        // to handle households with > 2 people.
        const sharePerUser = totalExpenses / 2

        const userWhoPaidMost = expensesByUser[0].name
        const differenceOwed = roundToTwo(
            expensesByUser[0].sumOfPayments - sharePerUser,
        )

        if (differenceOwed === 0) {
            message = 'Poravnano, nihče nikomur ne dolguje.'
        } else if (expensesByUser.length > 1) {
            const secondUser = expensesByUser[1].name
            message = `${secondUser} dolguje ${userWhoPaidMost} ${euro(differenceOwed)}`
        } else if (expensesByUser.length === 1) {
            const youPaidMost = userWhoPaidMost === req.session.passport.user
            message = youPaidMost
                ? `Dolgujejo ti ${euro(differenceOwed)}`
                : `Dolguješ ${euro(differenceOwed)}`
        }
    }
    return { message, expensesByUser, expensesByCategory }
}

module.exports.getLastExpenses = async (req, res) => {
    let currentUser = await User.findOne({
        username: req.session.passport.user,
        household: req.session.household,
    })

    let filterObject = {
        household: req.session.household,
        shared: true,
    }
    let filterObjectUser = {
        household: req.session.household,
        shared: false,
        payers: currentUser,
    }
    let sharedExpenses = await filterLastExpenses(filterObject, 10)
    let usersExpenses = await filterLastExpenses(filterObjectUser, 5)

    return { sharedExpenses, usersExpenses }
}

const filterLastExpenses = async (filterObject, limit = 10) => {
    let expenses = await Expense.find(filterObject)
        .sort({
            payDate: -1,
        })
        .populate({
            path: 'category',
            populate: {
                path: 'parentCategory',
            },
        })
        .populate('payers')
        .limit(limit)

    await Promise.all(
        expenses.map(async (expense) => {
            const neki = await generateCategoryLabel(expense.category)
            expense.categoryLabel = neki
        }),
    )
    return expenses
}
