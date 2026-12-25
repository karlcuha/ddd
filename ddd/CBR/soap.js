const sax = require('sax')

const SOAP = 'http://schemas.xmlsoap.org/soap/envelope/'
const PROXY = 'urn:currencies'
const DEFAULT_URL = 'http://127.0.0.1:8000/soap'

function escapeXml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function envelope(body) {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="${SOAP}"><soap:Body>${body}</soap:Body></soap:Envelope>`
}

function parseXml(xml) {
  const parser = sax.parser(true, { xmlns: true, strictEntities: true })
  const stack = [{ children: [] }]
  parser.ondoctype = () => { throw new Error('DOCTYPE запрещён') }
  parser.onopentag = tag => {
    const node = { name: tag.local, ns: tag.uri, text: '', children: [] }
    stack.at(-1).children.push(node)
    stack.push(node)
  }
  parser.ontext = parser.oncdata = text => { stack.at(-1).text += text }
  parser.onclosetag = () => stack.pop()
  parser.write(xml).close()
  const roots = stack[0].children
  if (roots.length !== 1) throw new Error('Некорректный XML')
  return roots[0]
}

function readBody(xml) {
  const root = parseXml(xml)
  const bodies = root.children.filter(node => node.ns === SOAP && node.name === 'Body')
  if (root.name !== 'Envelope' || root.ns !== SOAP ||
      bodies.length !== 1 || bodies[0].children.length !== 1) {
    throw new Error('Ожидается одно сообщение SOAP 1.1')
  }
  return bodies[0].children[0]
}

function fields(node) {
  return Object.fromEntries(node.children.map(child => [child.name, child.text.trim()]))
}

async function call(url, ns, method, params, timeout = 15000) {
  const args = Object.entries(params)
    .map(([key, value]) => `<${key}>${escapeXml(value)}</${key}>`).join('')
  const action = ns.endsWith('/') ? ns + method : `${ns}/${method}`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${action}"` },
    body: envelope(`<${method} xmlns="${ns}">${args}</${method}>`),
    signal: AbortSignal.timeout(timeout)
  })

  const xml = await response.text()
  let message
  try {
    message = readBody(xml)
  } catch {
    throw new Error(`Некорректный ответ SOAP (HTTP ${response.status})`)
  }
  if (message.name === 'Fault' && message.ns === SOAP) {
    throw new Error(fields(message).faultstring || 'Ошибка SOAP')
  }
  const result = message.children.find(child => child.name === `${method}Result`)
  if (!response.ok || message.ns !== ns || message.name !== `${method}Response` || !result) {
    throw new Error(`Неожиданный ответ на ${method} (HTTP ${response.status})`)
  }
  return result
}

module.exports = { PROXY, DEFAULT_URL, escapeXml, envelope, readBody, fields, call }
