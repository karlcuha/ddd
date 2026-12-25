const { call, DEFAULT_URL, PROXY } = require('./soap')

function createClient(url = DEFAULT_URL) {
  async function request(method, params) {
    const result = await call(url, PROXY, method, params, 20000)
    const data = JSON.parse(result.text)
    if (!Array.isArray(data)) throw new Error('Сервер не вернул массив')
    return data
  }

  return {
    getValutes: () => request('getValutes', {}),
    getValute: (code, from, to) => request('getValute', { code, from, to })
  }
}

async function main(args) {
  const client = createClient()
  if (args.length !== 0 && args.length !== 3) {
    throw new Error('Пример запуска: node CBR/client.js R01235 2023-03-01 2023-03-15')
  }
  const data = args.length ? await client.getValute(...args) : await client.getValutes()
  console.log(JSON.stringify(data, null, 2))
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.cause?.code === 'ECONNREFUSED' ? 'Сначала запустите сервер командой npm start' : error.message)
    process.exitCode = 1
  })
}

module.exports = { createClient }
