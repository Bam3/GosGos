const categoriesLabels = []
const categoriesInputData = []
const categoriesColor = []

//Categories Pie Chart, largest first like the category list
;[...expensesByCategory]
    .sort((a, b) => b.sumOfPayments - a.sumOfPayments)
    .forEach((category) => {
        categoriesLabels.push(category.name)
        categoriesInputData.push(category.sumOfPayments)
        categoriesColor.push(category.color)
    })

const dataCategories = {
    datasets: [
        {
            data: categoriesInputData,
            backgroundColor: categoriesColor,
            hoverOffset: 4,
        },
    ],

    labels: categoriesLabels,
}

const configCategories = {
    type: 'pie',
    data: dataCategories,
    options: {
        plugins: {
            tooltip: {
                callbacks: {
                    label: (context) =>
                        ` ${context.parsed.toLocaleString('sl-SI', {
                            style: 'currency',
                            currency: 'EUR',
                        })}`,
                },
            },
        },
    },
}
const myChart = new Chart(
    document.getElementById('myChartCategories'),
    configCategories,
)
