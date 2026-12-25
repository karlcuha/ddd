const { once } = require('node:events')
const { createServer } = require('./server')
const { createClient } = require('./client')

async function demo() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const client = createClient(`http://127.0.0.1:${server.address().port}/soap`)
    const rates = await client.getValutes()
    console.log('Курсы на сегодня')
    console.log(JSON.stringify(rates, null, 2))

    const history = await client.getValute('R01235', '2023-03-01', '2023-03-15')
    console.log('Курс доллара США за 1–15 марта 2023 года')
    console.log(JSON.stringify(history, null, 2))
  } finally {
    server.close()
  }
}

demo().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
