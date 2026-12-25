const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { envelope, escapeXml, readBody, fields, PROXY, DEFAULT_URL } = require('./soap')
const { createCbrClient } = require('./cbr-client')
const { ClientError, getValutes, getValute } = require('./rates')

const wsdl = fs.readFileSync(path.join(__dirname, 'proxy.wsdl'), 'utf8')

async function readRequest(req) {
  let xml = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    if (xml.length + chunk.length > 16384) throw new ClientError('Слишком большой запрос')
    xml += chunk
  }
  try {
    return readBody(xml)
  } catch {
    throw new ClientError('Некорректный запрос SOAP 1.1')
  }
}

async function dispatch(cbr, message) {
  if (message.ns !== PROXY) throw new ClientError('Неверное пространство имён')
  const keys = message.children.map(child => child.name)
  if (message.name === 'getValutes' && keys.length === 0) return getValutes(cbr)
  if (message.name === 'getValute' && keys.join(',') === 'code,from,to') {
    return getValute(cbr, fields(message))
  }
  throw new ClientError('Ожидается getValutes() или getValute(code, from, to)')
}

function createServer(cbr = createCbrClient()) {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/xml; charset=utf-8')
    if (req.method === 'GET' && req.url.toLowerCase() === '/soap?wsdl') {
      return res.end(wsdl.replace(DEFAULT_URL, `http://127.0.0.1:${req.socket.localPort}/soap`))
    }
    if (req.method !== 'POST' || req.url !== '/soap') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Для описания сервиса откройте /soap?wsdl')
    }

    try {
      const message = await readRequest(req)
      const data = await dispatch(cbr, message)
      const method = message.name
      const json = escapeXml(JSON.stringify(data))
      res.end(envelope(`<${method}Response xmlns="${PROXY}"><${method}Result>${json}</${method}Result></${method}Response>`))
    } catch (error) {
      const type = error instanceof ClientError ? 'Client' : 'Server'
      res.statusCode = 500
      res.end(envelope(`<soap:Fault><faultcode>soap:${type}</faultcode><faultstring>${escapeXml(error.message)}</faultstring></soap:Fault>`))
    }
  })
}

if (require.main === module) {
  const server = createServer()
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Порт 8000 уже занят' : error.message)
    process.exitCode = 1
  })
  server.listen(8000, '127.0.0.1', () => console.log(`SOAP-сервер запущен. WSDL: ${DEFAULT_URL}?wsdl`))
}

module.exports = { createServer }
