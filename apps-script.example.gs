/**
 * 이달의 사진 — 투표 수집 스크립트
 *
 * 구글 스프레드시트에 붙여 넣고 웹 앱으로 배포하면
 * 투표 페이지가 보내는 결과를 시트에 한 줄씩 기록합니다.
 *
 * 아래 SECRET 값을 아무 문자열로 바꾸고,
 * index.html 의 SECRET 에도 똑같이 적어 주세요.
 */

const SECRET = 'SET_SECRET';

// 수상작을 지정할 때 쓰는 집행부 비밀번호.
// 이 값은 웹사이트 코드에 들어가지 않으므로 SECRET 과 반드시 다르게 두세요.
const ADMIN_PW = 'SET_ADMIN_PW';

const SHEET_NAME = '응답';
const AWARD_SHEET = '수상';

const HEADERS = ['제출시각', '월', '이름', '부문', '사진ID', '제목', '제출ID'];
const AWARD_HEADERS = ['기록시각', '월', '부문', '사진ID', '제목'];


function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    const body = JSON.parse(e.postData.contents);

    if (body.action === 'award') {
      return setAward(body);
    }

    if (body.secret !== SECRET) {
      return reply({ ok: false, error: 'unauthorized' });
    }

    const name = String(body.name || '').trim().slice(0, 40);
    const month = String(body.month || '').slice(0, 10);
    const picks = Array.isArray(body.picks) ? body.picks : [];

    if (!name) return reply({ ok: false, error: '이름이 비어 있습니다.' });
    if (!picks.length) return reply({ ok: false, error: '선택한 사진이 없습니다.' });
    if (picks.length > 6) return reply({ ok: false, error: '선택이 너무 많습니다.' });

    const sheet = getSheet();

    // 같은 달에 같은 이름으로 이미 투표했는지 확인
    if (hasVoted(sheet, month, name)) {
      return reply({ ok: false, error: 'duplicate' });
    }

    const now = new Date();
    const submissionId = Utilities.getUuid().slice(0, 8);

    const rows = picks.map(function (p) {
      return [
        now,
        month,
        name,
        String(p.category || '').slice(0, 20),
        String(p.id || '').slice(0, 20),
        String(p.title || '').slice(0, 100),
        submissionId
      ];
    });

    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);

    return reply({ ok: true, count: rows.length });

  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}


/** 아카이브 페이지가 수상작 목록을 읽어 갈 때, 그리고 연결 확인용 */
function doGet(e) {
  if (e && e.parameter && e.parameter.awards) {
    return reply({ ok: true, awards: listAwards() });
  }
  return reply({ ok: true, message: '이달의 사진 투표 수집기가 켜져 있습니다.' });
}


/** 수상작 지정 — 부문마다 한 장, 다시 지정하면 덮어쓴다 */
function setAward(body) {
  if (String(body.pw || '') !== ADMIN_PW) {
    return reply({ ok: false, error: 'badpw' });
  }
  const month = String(body.month || '').slice(0, 10);
  const category = String(body.category || '').slice(0, 20);
  const id = String(body.id || '').slice(0, 30);
  const title = String(body.title || '').slice(0, 100);
  if (!month || !category || !id) {
    return reply({ ok: false, error: 'badrequest' });
  }

  const sheet = getAwardSheet();
  const last = sheet.getLastRow();
  if (last >= 2) {
    const rows = sheet.getRange(2, 2, last - 1, 2).getValues();   // B열 월, C열 부문
    for (var i = rows.length - 1; i >= 0; i--) {
      if (monthKey(rows[i][0]) === month && String(rows[i][1]) === category) {
        sheet.deleteRow(i + 2);
      }
    }
  }
  sheet.appendRow([new Date(), month, category, id, title]);
  return reply({ ok: true, awards: listAwards() });
}


function listAwards() {
  const sheet = getAwardSheet();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 5).getValues().map(function (r) {
    const at = r[0] instanceof Date ? r[0].toISOString() : String(r[0]);
    return { at: at, month: monthKey(r[1]), category: String(r[2]), id: String(r[3]), title: String(r[4]) };
  });
}


function getAwardSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(AWARD_SHEET);
  if (!sheet) sheet = ss.insertSheet(AWARD_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, AWARD_HEADERS.length).setValues([AWARD_HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
  }
  sheet.getRange('B:B').setNumberFormat('@');
  return sheet;
}


/** 같은 달, 같은 이름의 투표가 이미 있는지 */
function hasVoted(sheet, month, name) {
  const last = sheet.getLastRow();
  if (last < 2) return false;
  const rows = sheet.getRange(2, 2, last - 1, 2).getValues();   // B열 월, C열 이름
  const target = tidy(name);
  for (var i = 0; i < rows.length; i++) {
    if (monthKey(rows[i][0]) === month && tidy(String(rows[i][1])) === target) return true;
  }
  return false;
}


/** 시트가 '2026-08' 을 날짜로 바꿔 저장해도 다시 'YYYY-MM' 으로 읽는다 */
function monthKey(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM');
  }
  return String(v).trim();
}


/** 공백과 대소문자 차이는 같은 이름으로 본다 */
function tidy(s) {
  return String(s).replace(/\s+/g, '').toLowerCase();
}


function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm');
  }
  // 월 칸이 날짜로 바뀌지 않게 매번 텍스트 서식을 지켜 준다
  sheet.getRange('B:B').setNumberFormat('@');
  return sheet;
}


function reply(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
