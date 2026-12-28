// Numbers the Slovenian way, e.g. 4.100,00 €. Only for display: form
// fields keep 1234.56, which the browser and the server can read
const formatters = new Map()
const getFormatter = (options) => {
    const key = JSON.stringify(options)
    if (!formatters.has(key)) {
        formatters.set(key, new Intl.NumberFormat('sl-SI', options))
    }
    return formatters.get(key)
}

// 4.100,00 €
module.exports.euro = (value) =>
    getFormatter({ style: 'currency', currency: 'EUR' }).format(value || 0)

// 4.100,00 without the currency, for tables. digits for e.g. percentages
module.exports.amount = (value, digits = 2) =>
    getFormatter({
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(value || 0)
