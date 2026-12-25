const { call, fields } = require('./soap')

const CBR_URL = 'https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx'
const CBR_NS = 'http://web.cbr.ru/'

function createCbrClient(url = CBR_URL) {
  async function request(method, params, rowName) {
    try {
      const result = await call(url, CBR_NS, method, params)
      const data = result.children[0]
      if (result.children.length !== 1 || data.text.trim() || data.children.some(row => row.name !== rowName)) {
        throw new Error('Неверная структура XML')
      }
      return data.children.map(fields)
    } catch (error) {
      const reason = error.name === 'TimeoutError' ? 'истекло время ожидания' :
        error.cause?.code || error.message
      throw new Error(`Ошибка ЦБ РФ при вызове ${method}: ${reason}`)
    }
  }

  return {
    GetCursOnDateXML(date) {
      return request('GetCursOnDateXML', { On_date: `${date}T00:00:00` }, 'ValuteCursOnDate')
    },
    EnumValutesXML(seld) {
      return request('EnumValutesXML', { Seld: seld }, 'EnumValutes')
    },
    GetCursDynamicXML(code, from, to) {
      return request('GetCursDynamicXML', {
        FromDate: `${from}T00:00:00`,
        ToDate: `${to}T00:00:00`,
        ValutaCode: code
      }, 'ValuteCursDynamic')
    }
  }
}

module.exports = { createCbrClient }
