/** Apps Script dán vào Google Sheet: gửi số liệu về app khi sheet đổi và ghi điểm danh từ app sang sheet. */
export const sheetScript = (appUrl: string, token: string) => `// Nối Google Sheet thu chi với app. Dán vào Tiện ích mở rộng > Apps Script, lưu, rồi chạy hàm "caiDat" một lần.
// Mã bên dưới chỉ dùng cho sheet này. Đừng gửi cho người khác.
const APP_URL = ${JSON.stringify(appUrl.replace(/\/$/, '') + '/api/sheet-sync')};
const MA = ${JSON.stringify(token)};
const TRANG = ['Tổng quan', 'Thành viên', 'Trận đấu', 'Thu chi khác', 'Cài đặt'];
const TRANG_DIEM_DANH = 'Điểm danh app';

function caiDat() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dongBo').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('dongBo').forSpreadsheet(SpreadsheetApp.getActive()).onChange().create();
  PropertiesService.getScriptProperties().deleteAllProperties();
  dongBo();
}

function dongBo() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const ss = SpreadsheetApp.getActive();
    const tz = ss.getSpreadsheetTimeZone();
    const sheets = {};
    ss.getSheets().forEach(function (sh) {
      const ten = sh.getName();
      if (TRANG.indexOf(ten) < 0 && !/^Quỹ \\d{4}$/.test(ten)) return;
      const rows = sh.getDataRange().getValues().map(function (r) {
        return r.map(function (c) { return c instanceof Date ? Utilities.formatDate(c, tz, 'yyyy-MM-dd') : c; });
      });
      // Số điện thoại không cần cho sổ quỹ nên không gửi đi.
      const h = rows.findIndex(function (r) { return r.indexOf('SĐT') >= 0; });
      if (h >= 0) { const c = rows[h].indexOf('SĐT'); rows.forEach(function (r) { r[c] = ''; }); }
      while (rows.length && rows[rows.length - 1].every(function (c) { return c === ''; })) rows.pop();
      sheets[ten] = rows;
    });
    const body = JSON.stringify({ sheets: sheets });
    const dau = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, body, Utilities.Charset.UTF_8));
    const nho = PropertiesService.getScriptProperties();
    // Không đổi thì vẫn gửi lại mỗi giờ để lấy điểm danh mới từ app.
    if (nho.getProperty('dau') === dau && Date.now() - Number(nho.getProperty('luc') || 0) < 3600e3) return;
    const res = UrlFetchApp.fetch(APP_URL, { method: 'post', contentType: 'application/json', payload: body, headers: { Authorization: 'Bearer ' + MA }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('App báo lỗi ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
    nho.setProperties({ dau: dau, luc: String(Date.now()) });
    ghiDiemDanh(ss, JSON.parse(res.getContentText()).attendance || []);
  } finally {
    lock.releaseLock();
  }
}

function ghiDiemDanh(ss, rows) {
  const sh = ss.getSheetByName(TRANG_DIEM_DANH) || ss.insertSheet(TRANG_DIEM_DANH, ss.getSheets().length);
  const all = [['Ngày', 'Loại trận', 'Đối thủ', 'Đội A', 'Đội B', 'Người đội A', 'Người đội B', 'Chưa xếp đội']].concat(rows);
  if (JSON.stringify(sh.getDataRange().getDisplayValues()) === JSON.stringify(all.map(function (r) { return r.map(String); }))) return;
  sh.clearContents();
  sh.getRange(1, 1, all.length, 8).setNumberFormat('@').setValues(all.map(function (r) { return r.map(String); }));
}
`;
