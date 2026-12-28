if (process.env.NODE_ENV !== 'production') {
    //s tem rečemo naj pogleda naš .env fajl in ga upošteva, ampak samo ko svmo v dev.
    require('dotenv').config()
}

const open = require('open')
const mongoose = require('mongoose')
const express = require('express')
const ejsMate = require('ejs-mate')
const path = require('path')
const methodOverride = require('method-override')
const { euro, amount } = require('./utils/format')
const catchAsync = require('./utils/catchAsync')
const ExpressError = require('./utils/ExpressError')
const passport = require('passport')
const LocalStrategy = require('passport-local')
const flash = require('connect-flash')
const session = require('express-session')
const fileUpload = require('express-fileupload')

const User = require('./models/user')

const {
    getAllCategoriesAndUsers,
    createExpense,
    getExpensesForFilter,
    updateExpense,
    deleteExpense,
    getLastExpenses,
    getSingleExpenseById,
} = require('./controllers/expense')

const { scanReceipt } = require('./controllers/receipt')

const {
    createApiKey,
    deleteApiKey,
    findUserByApiKey,
    receivePayment,
    countPendingPayments,
    getPendingPayments,
    getPendingPayment,
    deletePendingPayment,
    confirmPendingPayment,
} = require('./controllers/payments')

const { filterByCategoryAndDate } = require('./controllers/filters')

const {
    renderRegister,
    renderLogin,
    logoutUser,
    getLoggedinUser,
    registerUser,
} = require('./controllers/users')

const {
    createCategory,
    getCategory,
    getCategoriesToEdit,
    updateCategoriesOrCreate,
    getPopularCategories,
} = require('./controllers/categories')

const { updateSettings } = require('./controllers/settings')

const {
    getAvailableYears,
    getYearlyReport,
    getCategoryComparison,
    parseShare,
    monthLabels,
} = require('./controllers/report')

const {
    getAllLoggedInUserDebits,
    createDebit,
    getDebitContext,
    updateDebit,
    deleteDebit,
} = require('./controllers/debit')

const {
    getIncomePage,
    findIncome,
    getMembers,
    createIncome,
    updateIncome,
    deleteIncome,
    getMonthlyIncome,
    getMonthlySpending,
    getMonthSavings,
    toMonthValue,
    previousMonth,
    earnedMonthOf,
} = require('./controllers/income')

const {
    getLastMonthStartEndDate,
    getNextMonthStartEndDate,
} = require('./public/javascripts/pureFunctions')
// const {
//     getWhiskeyContext,
//     createWhiskey,
//     updateWhiskey,
//     deleteWhiskey,
// } = require('./controllers/whiskey')
// const { createNote, getWishlistContext } = require('./controllers/wishlist')
const { isLoggedIn } = require('./middleware')

//connect to DB
const MongoStore = require('connect-mongo')
const { authenticate } = require('passport')
const { emitKeypressEvents } = require('readline')
const { isEmpty } = require('lodash')

const dbUrl = process.env.DB_URL
//const dbUrl = 'mongodb://localhost:27017/gos-gos'
mongoose.connect(dbUrl)
const db = mongoose.connection
db.on('error', console.error.bind(console, 'connection error:'))
db.once('open', () => {
    console.log('Database connected')
})

const app = express()

const secret = process.env.SECRET || 'skrivnost'

const store = new MongoStore({
    mongoUrl: dbUrl,
    secret,
    //in seconds
    touchAfter: 24 * 3600,
})

store.on('error', function (e) {
    console.log('SESSION STORE ERROR!', e)
})
const sessionConfig = {
    store,
    //s tem preimenujemo default name cookia
    name: 'Session',
    secret,
    resave: false,
    saveUninitialized: true,
    cookie: {
        // httpOnly je za varnost, cross scripting?
        httpOnly: true,
        //secure: true,
        //nastavimo datom kdaj potece sej, da user ne ostan logiran v ms!
        expires: Date.now() + 1000 * 60 * 60 * 24 * 7,
        maxAge: 1000 * 60 * 60 * 24 * 7,
    },
}

// Payments sent from the phone (iPhone Shortcuts, Android MacroDroid).
// Authenticated with the user's personal key, before the session
// middleware so these calls do not create sessions
app.post('/api/payments', express.json({ limit: '16kb' }), async (req, res) => {
    try {
        const user = await findUserByApiKey(req)
        if (!user) {
            return res.status(401).json({ error: 'Napačen ključ.' })
        }
        const result = await receivePayment(user, req.body || {})
        res.status(result.error ? 400 : 200).json(result)
    } catch (e) {
        console.log('Receiving payment failed', e)
        res.status(500).json({ error: 'Plačila ni bilo mogoče shraniti.' })
    }
})
// Broken JSON from the phone gets a JSON answer, not the error page
app.use('/api', (err, req, res, next) => {
    res.status(err.status || 400).json({ error: 'Napačni podatki.' })
})

app.use(session(sessionConfig))

//middle ware
app.engine('ejs', ejsMate)
app.set('view engine', 'ejs')
// Number formatting for every view: euro(4100) = 4.100,00 €
app.locals.euro = euro
app.locals.amount = amount
app.set('views', path.join(__dirname, 'views'))
app.set('contollers', path.join(__dirname, 'controllers'))
app.set('public', path.join(__dirname, 'public'))
app.use(flash())

// Use the express-fileupload middleware
app.use(fileUpload())
app.use(
    express.urlencoded({
        extended: true,
    }),
)
app.use(methodOverride('_method'))
app.use(express.static('public'))

app.use(passport.initialize())
app.use(passport.session())
passport.use(new LocalStrategy(User.authenticate()))

passport.serializeUser(User.serializeUser())
passport.deserializeUser(User.deserializeUser())

// Which menu item the page belongs to, to highlight it
const getActiveNav = (req) => {
    const path = req.path
    if (path === '/expenses/new') return 'add'
    if (path === '/myexpenses') return 'mine'
    if (path === '/expenses') {
        return req.query.share === 'false' ? 'mine' : 'shared'
    }
    if (path.startsWith('/expenses')) return 'shared'
    if (path.startsWith('/report')) return 'report'
    if (path.startsWith('/incomes')) return 'incomes'
    if (path.startsWith('/payments')) return 'payments'
    if (path.startsWith('/search')) return 'search'
    if (path.startsWith('/categories')) return 'categories'
    if (path.startsWith('/debits')) return 'debits'
    if (path.startsWith('/settings')) return 'settings'
    return null
}

//local storage for storing things you need in templates...
app.use(
    catchAsync(async (req, res, next) => {
        res.locals.currentUser = req.user
        res.locals.activeNav = getActiveNav(req)
        res.locals.success = req.flash('success')
        res.locals.error = req.flash('error')
        res.locals.pendingCount =
            req.user && req.session.household
                ? await countPendingPayments(req)
                : 0
        next()
    }),
)

//first connection
app.get('/', isLoggedIn, async (req, res) => {
    res.redirect('/expenses/new')
})

app.get(
    '/expenses/new',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const { users, categories } = await getAllCategoriesAndUsers(req, res)
        const { sharedExpenses, usersExpenses } = await getLastExpenses(
            req,
            res,
        )
        const popularCategories = await getPopularCategories(req)
        const currentHousehold = (await getLoggedinUser(req)).household
        // Opened from a payment sent by the phone: fill in its values
        const pending = req.query.pending
            ? await getPendingPayment(req, req.query.pending)
            : null

        res.render('expenses/create-edit', {
            users,
            categories,
            expense: null,
            sharedExpenses,
            usersExpenses,
            mode: 'create',
            popularCategories: popularCategories,
            currentHousehold,
            pending,
        })
    }),
)

app.get(
    '/expenses/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const expense = await getSingleExpenseById(req, res)
        if (!expense) {
            req.flash('error', 'Iskanega stroška ni moč najti!')
            return res.redirect('/expenses/new')
        }
        res.render('expenses/show', { expense })
    }),
)

app.get(
    '/expenses/:id/edit',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const expense = await getSingleExpenseById(req, res)
        const { users, categories } = await getAllCategoriesAndUsers(req, res)
        const popularCategories = await getPopularCategories(req)
        if (!expense) {
            req.flash('error', 'Iskanega stroška ni moč najti!')
            return res.redirect('/expenses/new')
        }
        const currentHousehold = (await getLoggedinUser(req)).household

        res.render('expenses/create-edit', {
            expense,
            users,
            categories,
            mode: 'edit',
            popularCategories,
            currentHousehold,
        })
    }),
)

app.get(
    '/myexpenses',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const from = `${new Date().toISOString().substring(0, 8)}01`
        const to = new Date().toISOString().substring(0, 10)
        return res.redirect(`/expenses?from=${from}&to=${to}&share=${false}`)
    }),
)
app.get(
    '/expenses',
    isLoggedIn,
    catchAsync(async (req, res) => {
        if (req.query.lastMonth === 'true' || req.query.nextMonth === 'true') {
            const share = req.query.share === 'false' ? 'false' : 'true'
            let { from, to } =
                req.query.lastMonth === 'true'
                    ? getLastMonthStartEndDate(req.query.from)
                    : getNextMonthStartEndDate(req.query.from)
            return res.redirect(
                `/expenses?from=${from}&to=${to}&share=${share}`,
            )
        } else {
            let { from, to, share, category } = req.query
            if (!from || !to) {
                from = `${new Date().toISOString().substring(0, 8)}01`
                to = new Date().toISOString().substring(0, 10)
                return res.redirect(
                    `/expenses?from=${from}&to=${to}&share=${true}`,
                )
            }
            if (from > to) {
                req.flash('error', 'Začetni datum ne mora biti po končnem!')
                res.redirect('/expenses/new')
            } else {
                const context = await getExpensesForFilter(req, res, {
                    from,
                    to,
                    share,
                    category,
                })
                const monthSavings = await getMonthSavings(req, {
                    from,
                    to,
                    share,
                })
                res.render('expenses/index', { ...context, monthSavings })
            }
        }
    }),
)

app.get(
    '/search',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const from = `${new Date().toISOString().substring(0, 8)}01`
        const to = new Date().toISOString().substring(0, 10)
        const categoriesAndUsers = await getAllCategoriesAndUsers(req, res)
        const context = await filterByCategoryAndDate(req, res)
        res.render('expenses/search', {
            categoriesAndUsers,
            context,
            from,
            to,
        })
    }),
)

app.post(
    '/search',
    isLoggedIn,
    catchAsync(async (req, res) => {
        if (req.body.lastMonth === undefined) {
            const context = await filterByCategoryAndDate(
                req,
                res,
                req.body.filteredByDate,
                req.body.dateFrom,
                req.body.dateTo,
                req.body.category,
                req.body.subCategory,
                req.body.keyword,
            )
            const categoriesAndUsers = await getAllCategoriesAndUsers(req, res)
            res.render('expenses/search', {
                context,
                categoriesAndUsers,
                // Keep the chosen period in the date fields
                from:
                    req.body.dateFrom ||
                    `${new Date().toISOString().substring(0, 8)}01`,
                to:
                    req.body.dateTo ||
                    new Date().toISOString().substring(0, 10),
            })
        } else {
            let { from, to } = getLastMonthStartEndDate()
            const lastMonths = await getExpensesForFilter(req, res, {
                from,
                to,
                share: 'true',
            })
            const monthSavings = await getMonthSavings(req, {
                from,
                to,
                share: 'true',
            })
            res.render('expenses/index', { ...lastMonths, monthSavings })
        }
    }),
)

app.post(
    '/expenses',
    isLoggedIn,
    catchAsync(async (req, res, next) => {
        const newExpenseMessage = await createExpense(req, res)
        if (newExpenseMessage.type === 'error') {
            req.flash(newExpenseMessage.type, newExpenseMessage.message)
            res.redirect('/expenses/new')
            next()
        } else {
            if (req.body.pendingPayment) {
                await deletePendingPayment(req, req.body.pendingPayment)
            }
            req.flash(newExpenseMessage.type, newExpenseMessage.message)
            res.redirect(`/expenses/${newExpenseMessage.newExpense._id}`)
        }
    }),
)
app.post(
    '/expenses/filter',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const formData = req.body
        let url = `/expenses?from=${formData.dateFrom}&to=${formData.dateTo}&share=${formData.share}`
        if (formData.lastMonth === 'true') url += '&lastMonth=true'
        if (formData.nextMonth === 'true') url += '&nextMonth=true'
        res.redirect(url)
    }),
)

app.put(
    '/expenses/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        updateExpense(req, res)
    }),
)

app.delete(
    '/expenses/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        deleteExpense(req, res)
    }),
)

app.get(
    '/report',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const availableYears = await getAvailableYears(req)
        const year = parseInt(req.query.year) || new Date().getFullYear()
        const share = parseShare(req.query.share)
        const report = await getYearlyReport(req, { year, share })
        const incomeMonths = await getMonthlyIncome(req, { year, share })
        const spendingMonths = await getMonthlySpending(req, { year, share })
        const sum = (months) => months.reduce((total, m) => total + m, 0)
        res.render('report/index', {
            ...report,
            availableYears,
            incomeMonths,
            incomeTotal: sum(incomeMonths),
            spendingMonths,
            spendingTotal: sum(spendingMonths),
        })
    }),
)

app.get(
    '/report/compare',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const availableYears = await getAvailableYears(req)
        const { categories } = await getAllCategoriesAndUsers(req, res)
        const share = parseShare(req.query.share)
        // ?years=2023&years=2024 or a single ?years=2024; default last 3 years
        let years = [].concat(req.query.years || [])
        years = years.map((year) => parseInt(year)).filter(Boolean)
        if (years.length === 0) years = availableYears.slice(0, 3)

        const categoryId = req.query.category
        let comparison = null
        if (categoryId) {
            comparison = await getCategoryComparison(req, {
                categoryId,
                years,
                share,
            })
            if (!comparison) {
                req.flash('error', 'Iskane kategorije ni moč najti!')
                return res.redirect('/report/compare')
            }
        }
        res.render('report/compare', {
            availableYears,
            categories,
            categoryId,
            years,
            share,
            comparison,
            monthLabels,
        })
    }),
)

app.get('/categories/new', isLoggedIn, (req, res) => {
    res.render('categories/new')
})

app.get(
    '/categories/:id/edit',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const { id } = req.params
        const categories = await getCategory(req, res, id)
        if (!categories) {
            req.flash('error', 'Iskane kategorije ni moč najti!')
            return res.redirect('/categories')
        }
        res.render('categories/edit', {
            categories,
            id,
        })
    }),
)

app.get(
    '/categories',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const context = await getAllCategoriesAndUsers(req, res)
        res.render('categories/index', context)
    }),
)

app.post(
    '/categories',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const newCategory = await createCategory(req)
        req.flash('success', 'Kategorija dodan in shranjen')
        res.redirect(`/categories/${newCategory._id}/edit`)
    }),
)
app.put(
    '/categories/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const result = await updateCategoriesOrCreate(
            req,
            res,
            getCategoriesToEdit(req, res),
        )
        if (!result) {
            req.flash('error', 'Iskane kategorije ni moč najti!')
        } else if (result.deactivatedCount > 0) {
            req.flash(
                'success',
                'Podkategorije z vnešenimi stroški niso izbrisane, ampak so nastavljene kot neaktivne.',
            )
        }
        res.redirect('/categories')
    }),
)
app.post(
    '/expenses/scan',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const result = await scanReceipt(req)
        res.status(result.error ? 400 : 200).json(result)
    }),
)

app.get(
    '/debits',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const debits = await getAllLoggedInUserDebits(req, res)
        res.render('debits/index', { debits })
    }),
)

app.get(
    '/debits/new',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const context = await getAllCategoriesAndUsers(req, res)
        res.render('debits/new', { context })
    }),
)

app.post(
    '/debits',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const newDebit = await createDebit(req, res)
        req.flash('success', 'Trajnik dodan in shranjen')
        res.redirect(`/debits`)
    }),
)

app.get(
    '/debits/:id/edit',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const context = await getDebitContext(req, res)
        const usersAndCategories = await getAllCategoriesAndUsers(req, res)
        if (!context) {
            req.flash('error', 'Iskanega trajnika ni moč najti!')
            return res.redirect('/debits/new')
        }
        res.render('debits/edit', {
            context,
            usersAndCategories,
        })
    }),
)

app.put(
    '/debits/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        updateDebit(req, res)
    }),
)

app.delete(
    '/debits/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        deleteDebit(req, res)
    }),
)

app.get(
    '/incomes',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const year = parseInt(req.query.year) || new Date().getFullYear()
        const page = await getIncomePage(req, year)
        res.render('incomes/index', {
            ...page,
            year,
            form: {
                user: String(req.session.usersID),
                month: toMonthValue(),
                // A salary is usually for the month before it is paid
                earnedMonth: toMonthValue(previousMonth()),
                amount: '',
                description: 'Plača',
            },
        })
    }),
)
app.post(
    '/incomes',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const { income, error } = await createIncome(req)
        if (error) {
            req.flash('error', error)
            return res.redirect('/incomes')
        }
        req.flash('success', `Prihodek ${euro(income.amount)} je shranjen.`)
        res.redirect(`/incomes?year=${income.month.getUTCFullYear()}`)
    }),
)
app.get(
    '/incomes/:id/edit',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const income = await findIncome(req, req.params.id)
        if (!income) {
            req.flash('error', 'Iskanega prihodka ni moč najti!')
            return res.redirect('/incomes')
        }
        res.render('incomes/edit', {
            income,
            members: await getMembers(req),
            form: {
                user: String(income.user),
                month: toMonthValue(income.month),
                earnedMonth: toMonthValue(earnedMonthOf(income)),
                amount: income.amount,
                description: income.description,
            },
        })
    }),
)
app.put(
    '/incomes/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const { income, error } = await updateIncome(req, req.params.id)
        if (error) {
            req.flash('error', error)
            return res.redirect(
                income ? `/incomes/${income.id}/edit` : '/incomes',
            )
        }
        req.flash('success', 'Prihodek je posodobljen.')
        res.redirect(`/incomes?year=${income.month.getUTCFullYear()}`)
    }),
)
app.delete(
    '/incomes/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const income = await deleteIncome(req, req.params.id)
        if (income) req.flash('success', 'Prihodek je izbrisan.')
        res.redirect(
            income
                ? `/incomes?year=${income.month.getUTCFullYear()}`
                : '/incomes',
        )
    }),
)
// app.get(
//     '/whiskies/wishlist',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         const context = await getWishlistContext()
//         res.render('whiskies/wishlist/index', context)
//     })
// )

// app.get(
//     '/whiskies/wishlist/new',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         res.render('whiskies/wishlist/new')
//     })
// )

// app.post(
//     '/whiskies/wishlist',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         const newNote = await createNote(req.body)

//         req.flash('success', 'Zapis dodan in shranjen!')
//         res.redirect(`/whiskies/wishlist`)
//     })
// )

// app.get(
//     '/whiskies',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         const context = await getWhiskeyContext()
//         res.render('whiskies/index', context)
//     })
// )

// app.get(
//     '/whiskies/new',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         res.render('whiskies/new')
//     })
// )

// app.get(
//     '/whiskies/:id',
//     catchAsync(async (req, res) => {
//         const id = req.params.id
//         const context = await getWhiskeyContext(id)
//         if (!context) {
//             req.flash('error', 'Iskanega viskija ni moč najti!')
//             return res.redirect('/whiskies')
//         }
//         res.render('whiskies/show', context)
//     })
// )

// app.get(
//     '/whiskies/:id/edit',
//     catchAsync(async (req, res) => {
//         const id = req.params.id
//         const context = await getWhiskeyContext(id)
//         if (!context) {
//             req.flash('error', 'Iskanega viskija ni moč najti!')
//             return res.redirect('/whiskies')
//         }
//         res.render('whiskies/edit', {
//             context,
//         })
//     })
// )

// app.post(
//     '/whiskies',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         const newWhiskey = await createWhiskey(req.body)
//         req.flash('success', 'Viski dodan in shranjen!')
//         res.redirect(`/whiskies/${newWhiskey._id}`)
//     })
// )

// app.put(
//     '/whiskies/:id',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         updateWhiskey(req, res)
//     })
// )

// app.delete(
//     '/whiskies/:id',
//     isLoggedIn,
//     catchAsync(async (req, res) => {
//         deleteWhiskey(req, res)
//     })
// )

app.get('/register', renderRegister)
app.get('/login', renderLogin)
app.get('/logout', logoutUser)
app.get(
    '/settings',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const user = await getLoggedinUser(req)
        const household = user.household
        // A new key is shown only once, right after it is created
        const newApiKey = req.session.newApiKey
        delete req.session.newApiKey
        const protocol = req.get('x-forwarded-proto') || req.protocol
        res.render('users/settings', {
            user,
            household,
            newApiKey,
            paymentsUrl: `${protocol}://${req.get('host')}/api/payments`,
        })
    }),
)
app.post(
    '/settings',
    isLoggedIn,
    catchAsync(async (req, res) => {
        await updateSettings(req)
        req.flash('success', 'Nastavitve so bile uspešno shranjene.')
        res.redirect(`/settings`)
    }),
)

app.post(
    '/settings/api-key',
    isLoggedIn,
    catchAsync(async (req, res) => {
        req.session.newApiKey = await createApiKey(req)
        res.redirect('/settings#phone')
    }),
)
app.delete(
    '/settings/api-key',
    isLoggedIn,
    catchAsync(async (req, res) => {
        await deleteApiKey(req)
        req.flash(
            'success',
            'Ključ je izbrisan, telefon ne more več pošiljati plačil.',
        )
        res.redirect('/settings#phone')
    }),
)

app.get(
    '/payments',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const payments = await getPendingPayments(req)
        res.render('payments/index', { payments })
    }),
)
app.post(
    '/payments/:id/confirm',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const expense = await confirmPendingPayment(req, req.params.id)
        if (!expense) {
            req.flash('error', 'Iskanega plačila ni moč najti!')
        } else {
            req.flash('success', `Strošek ${euro(expense.cost)} je shranjen.`)
        }
        res.redirect('/payments')
    }),
)
app.delete(
    '/payments/:id',
    isLoggedIn,
    catchAsync(async (req, res) => {
        const payment = await deletePendingPayment(req, req.params.id)
        if (payment) req.flash('success', 'Plačilo je zavrženo.')
        res.redirect('/payments')
    }),
)

app.post(
    '/login',
    passport.authenticate('local', {
        failureFlash: true,
        failureRedirect: '/login',
    }),
    async (req, res) => {
        const redirectUrl = req.session.returnTo || '/expenses/new'
        delete req.session.returnTo
        req.flash(
            'success',
            `${req.session.passport.user}, pozdravljen v GosGos!`,
        )
        //on login get users household and save it in session
        const loggedinUser = await getLoggedinUser(req)
        req.session.household = loggedinUser.household._id
        req.session.usersID = loggedinUser._id
        res.redirect(redirectUrl)
    },
)

app.post('/register', async (req, res, next) => {
    try {
        const registeredUser = await registerUser(req.body)
        req.login(registeredUser, (err) => {
            if (err) return next(err)
            // Same session values the login route sets
            req.session.household = registeredUser.household
            req.session.usersID = registeredUser._id
            req.flash('success', 'Pozdravljen v GosGos!')
            res.redirect('/expenses/new')
        })
    } catch (e) {
        req.flash('error', e.message)
        res.redirect('/register')
        console.log('napaka!', e)
    }
})

app.all('*', (req, res, next) => {
    next(new ExpressError('Strani ni mogoče najti.', 404))
})
//error Handler
app.use((err, req, res, next) => {
    const { statusCode = 500 } = err
    if (!err.message) err.message = 'Prišlo je do napake.'
    res.status(statusCode).render('error', {
        err,
    })
})
//open port&listen
const port = process.env.PORT || 3002
app.listen(port, () => {
    console.log(`Serving on port ${port}`)
    if (process.env.NODE_ENV === 'development') {
        open(`http://localhost:${port}`)
    }
})

//> db.expenses.find({ $and: [{ $expr: { $eq: [{$month: "$payDate" },6]}},{ $expr: { $eq: [{$year: "$payDate" },2021]}}]});
