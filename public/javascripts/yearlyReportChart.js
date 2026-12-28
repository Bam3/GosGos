// 4.100,00 € in tooltips, 4.000 € on the axis
const formatEuro = (value, digits = 2) =>
    new Intl.NumberFormat('sl-SI', {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(value)

//Stacked bar chart: one bar per month, one stack segment per category
const yearlyReportDatasets = categoryRows.map((row) => ({
    label: row.name,
    data: row.months,
    backgroundColor: row.color || '#adb5bd',
}))

new Chart(document.getElementById('yearlyReportChart'), {
    type: 'bar',
    data: {
        labels: monthLabels,
        datasets: yearlyReportDatasets,
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
            mode: 'index',
            intersect: false,
        },
        plugins: {
            legend: {
                position: 'bottom',
                labels: { boxWidth: 12 },
            },
            tooltip: {
                callbacks: {
                    label: (context) =>
                        `${context.dataset.label}: ${formatEuro(context.parsed.y)}`,
                },
            },
        },
        scales: {
            x: { stacked: true },
            y: {
                stacked: true,
                ticks: { callback: (value) => formatEuro(value, 0) },
            },
        },
    },
})

// Income and everything spent side by side, with the savings as a line.
// A separate chart, so the income does not squeeze the category bars
if (savingsData) {
    const { incomeMonths, spendingMonths, spendingLabel } = savingsData
    new Chart(document.getElementById('savingsChart'), {
        type: 'bar',
        data: {
            labels: monthLabels,
            datasets: [
                {
                    type: 'line',
                    label: 'Prihranek',
                    data: incomeMonths.map((income, i) =>
                        income || spendingMonths[i]
                            ? Math.round((income - spendingMonths[i]) * 100) /
                              100
                            : null,
                    ),
                    borderColor: '#212529',
                    backgroundColor: '#212529',
                    borderWidth: 2,
                    pointRadius: 3,
                    tension: 0.2,
                    order: -1,
                },
                {
                    label: 'Prihodki',
                    data: incomeMonths,
                    backgroundColor: '#2A9D8F',
                },
                {
                    label: spendingLabel,
                    data: spendingMonths,
                    backgroundColor: '#E76F51',
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 12 } },
                tooltip: {
                    callbacks: {
                        label: (context) =>
                            `${context.dataset.label}: ${formatEuro(context.parsed.y)}`,
                    },
                },
            },
            scales: {
                y: { ticks: { callback: (value) => formatEuro(value, 0) } },
            },
        },
    })
}
