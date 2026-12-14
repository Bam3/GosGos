const User = require('../models/user')
const Household = require('../models/household')

module.exports.renderRegister = (req, res) => {
    res.render('users/register')
}

module.exports.renderLogin = (req, res) => {
    res.render('users/login')
}

module.exports.logoutUser = (req, res, next) => {
    req.logout(function (err) {
        if (err) {
            return next(err)
        }
        res.redirect('/')
    })
}

// Creates the user together with a new household of which they are the
// only member. Returns the registered user.
module.exports.registerUser = async (body) => {
    const {
        email,
        username,
        password,
        color,
        nickName,
        householdName,
        householdAddress,
    } = body

    const household = new Household({
        name: householdName?.trim(),
        address: householdAddress?.trim(),
        color,
        defaultToSharedExpense: false,
    })
    // Check the household before the user exists, so a bad household
    // does not leave a user behind without one
    await household.validate()

    const user = new User({
        email,
        username,
        roll: 'user',
        color,
        nickName: nickName?.trim(),
        household: household._id,
    })
    const registeredUser = await User.register(user, password)

    household.members = [registeredUser._id]
    try {
        await household.save()
    } catch (e) {
        await User.deleteOne({ _id: registeredUser._id })
        throw e
    }
    return registeredUser
}

module.exports.getLoggedinUser = async (req) => {
    const loggedinUser = await User.findOne({
        username: req.session.passport.user,
    }).populate('household')
    return loggedinUser
}
