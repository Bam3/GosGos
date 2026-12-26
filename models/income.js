const mongoose = require('mongoose')
const Schema = mongoose.Schema

// Income of one household member for one month, e.g. a salary or a bonus
const incomeSchema = new Schema({
    user: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    household: {
        type: Schema.Types.ObjectId,
        ref: 'Household',
        required: true,
        index: true,
    },
    amount: {
        type: Number,
        required: true,
        min: 0.01,
    },
    // First day of the month the income was received in, in UTC. Savings
    // compare it with the expenses of this month
    month: {
        type: Date,
        required: true,
    },
    // First day of the month the income was earned for, e.g. November for
    // a salary paid in December. Missing on older entries: same as month
    earnedMonth: {
        type: Date,
    },
    description: {
        type: String,
        trim: true,
        maxlength: 100,
    },
    inputDate: {
        type: Date,
        default: Date.now,
    },
})
module.exports = mongoose.model('Income', incomeSchema)
