class ClientError extends Error {}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false
  const day = new Date(`${date}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === date
}

function rateValue(row) {
  const value = Number(row.Vcurs?.replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) throw new Error('Некорректный курс в ответе ЦБ РФ')
  return value
}

async function getValutes(cbr) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
  const [rates, currencies] = await Promise.all([
    cbr.GetCursOnDateXML(today),
    cbr.EnumValutesXML(false)
  ])

  return rates.map(rate => {
    // В курсах Vcode — число ISO, в справочнике Vcode — код для запроса истории.
    const matches = currencies.filter(item => item.VcharCode && item.VcharCode === rate.VchCode)
    const currency = matches.length === 1
      ? matches[0]
      : matches.find(item => Number(item.VnumCode) === Number(rate.Vcode))
    if (!currency?.Vcode || !rate.Vname) {
      throw new Error(`Не удалось определить валюту ${rate.VchCode || ''} в справочнике ЦБ РФ`)
    }
    return { code: currency.Vcode, name: rate.Vname, value: rateValue(rate) }
  })
}

async function getValute(cbr, { code, from, to }) {
  code = code?.toUpperCase()
  if (!/^R\d{5}[A-Z]?$/.test(code)) throw new ClientError('Укажите код ЦБ РФ, например R01235')
  if (!validDate(from) || !validDate(to)) throw new ClientError('Укажите даты в формате ГГГГ-ММ-ДД')
  if (from > to) throw new ClientError('Дата начала позже даты окончания')

  const history = await cbr.GetCursDynamicXML(code, from, to)
  return history.map(row => {
    // Дата котировки сохраняется в календаре ЦБ даже при наличии +03:00 в XML.
    const date = row.CursDate?.split('T')[0]
    if (!validDate(date)) throw new Error('Некорректная дата в ответе ЦБ РФ')
    return { date: date.split('-').reverse().join('.'), value: rateValue(row) }
  })
}

module.exports = { ClientError, getValutes, getValute }
