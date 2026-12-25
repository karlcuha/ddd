const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { createClient } = require('../CBR/client')
const { createServer } = require('../CBR/server')
const { createCbrClient } = require('../CBR/cbr-client')

const sample = {
  GetCursOnDateXML: `
    <ValuteCursOnDate><Vname> Доллар США </Vname><VchCode>USD</VchCode><Vcode>840</Vcode><Vcurs>74.8932</Vcurs></ValuteCursOnDate>
    <ValuteCursOnDate><Vname>Иена</Vname><VchCode>JPY</VchCode><Vcode>392</Vcode><Vnom>100</Vnom><Vcurs>55,25</Vcurs></ValuteCursOnDate>`,
  EnumValutesXML: `
    <EnumValutes><Vcode>R01820</Vcode><VcharCode>JPY</VcharCode><VnumCode>392</VnumCode></EnumValutes>
    <EnumValutes><Vcode> R01235 </Vcode><VcharCode>USD </VcharCode><VnumCode>840</VnumCode></EnumValutes>`,
  GetCursDynamicXML: `
    <ValuteCursDynamic><CursDate>2023-03-01T00:00:00+03:00</CursDate><Vcurs>74.8932</Vcurs></ValuteCursDynamic>`
}

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}`
}

async function setup(t, replies = sample) {
  const calls = []
  const bank = http.createServer(async (req, res) => {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) body += chunk
    const action = req.headers.soapaction
    calls.push({ action, body })
    const method = action?.match(/^"http:\/\/web\.cbr\.ru\/(\w+)"$/)?.[1]
    const rows = replies[method]
    res.setHeader('Content-Type', 'text/xml; charset=utf-8')
    const fault = '<s:Fault><faultcode>s:Server</faultcode><faultstring>Нет связи с ЦБ</faultstring></s:Fault>'
    if (rows === undefined) res.statusCode = 500
    const answer = rows === undefined ? fault :
      `<${method}Response xmlns="http://web.cbr.ru/"><${method}Result>
        <ValuteData xmlns="">${rows}</ValuteData>
      </${method}Result></${method}Response>`
    res.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${answer}</s:Body></s:Envelope>`)
  })
  const bankUrl = await listen(t, bank)
  const proxy = createServer(createCbrClient(bankUrl))
  const url = `${await listen(t, proxy)}/soap`
  return { client: createClient(url), url, calls }
}

test('getValutes объединяет справочник с курсами независимо от порядка записей', async t => {
  const { client, calls } = await setup(t)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const rates = await client.getValutes()
  assert.deepEqual(rates, [
    { code: 'R01235', name: 'Доллар США', value: 74.8932 },
    { code: 'R01820', name: 'Иена', value: 55.25 }
  ])
  assert.equal(calls.length, 2)
  assert.ok(calls.some(c => c.body.includes(`<On_date>${today}T00:00:00</On_date>`)))
  assert.ok(calls.some(c => c.body.includes('<Seld>false</Seld>')))
})

test('getValute передаёт код из списка и обе даты, сохраняет день котировки', async t => {
  const { client, calls } = await setup(t)
  const [usd] = await client.getValutes()
  const history = await client.getValute(usd.code, '2023-03-01', '2023-03-15')
  assert.deepEqual(history, [{ date: '01.03.2023', value: 74.8932 }])
  assert.equal(calls.length, 3)
  assert.equal(calls[2].action, '"http://web.cbr.ru/GetCursDynamicXML"')
  assert.ok(calls[2].body.includes('<FromDate>2023-03-01T00:00:00</FromDate><ToDate>2023-03-15T00:00:00</ToDate><ValutaCode>R01235</ValutaCode>'))
})

test('при отсутствии котировок возвращается пустой массив', async t => {
  const { client } = await setup(t, { GetCursDynamicXML: '' })
  assert.deepEqual(await client.getValute('R01235', '2024-02-29', '2024-02-29'), [])
})

test('ошибки кода и дат обрабатываются до обращения в ЦБ', async t => {
  const { client, calls } = await setup(t)
  await assert.rejects(client.getValute('USD', '2023-03-01', '2023-03-15'), /код ЦБ/)
  await assert.rejects(client.getValute('R01235', '2023-02-29', '2023-03-15'), /ГГГГ-ММ-ДД/)
  await assert.rejects(client.getValute('R01235', '2023-03-15', '2023-03-01'), /позже/)
  assert.equal(calls.length, 0)
})

test('клиент получает сообщение SOAP Fault от ЦБ', async t => {
  const { client } = await setup(t, {})
  await assert.rejects(client.getValute('R01235', '2023-03-01', '2023-03-15'), /Нет связи с ЦБ/)
})

test('отсутствующий курс нельзя заменить нулём', async t => {
  const { client } = await setup(t, { GetCursDynamicXML: '<ValuteCursDynamic><CursDate>2023-03-01</CursDate></ValuteCursDynamic>' })
  await assert.rejects(client.getValute('R01235', '2023-03-01', '2023-03-15'), /Некорректный курс/)
})

test('сервер публикует WSDL и возвращает SOAP Fault для неверного XML', async t => {
  const { url, calls } = await setup(t)
  const wsdl = await (await fetch(`${url}?wsdl`)).text()
  assert.ok(wsdl.includes(`location="${url}"`))
  assert.ok(wsdl.includes('soapAction="urn:currencies/getValutes"'))
  assert.ok(wsdl.includes('soapAction="urn:currencies/getValute"'))
  const response = await fetch(url, { method: 'POST', body: '<invalid>' })
  assert.equal(response.status, 500)
  assert.match(await response.text(), /<faultcode>soap:Client<\/faultcode>/)
  assert.equal(calls.length, 0)
})
