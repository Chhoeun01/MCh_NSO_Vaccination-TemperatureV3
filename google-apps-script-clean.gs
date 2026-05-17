function doGet(e) {
  var action = e && e.parameter ? e.parameter.action : "";
  var callback = e && e.parameter ? e.parameter.callback : "";

  if (action === "departments") {
    return mctcApiResponse({ ok: true, departments: mctcGetDepartments() }, callback);
  }

  if (action !== "list") {
    return mctcApiResponse({ ok: true, message: "Maxicare temperature API is running." }, callback);
  }

  var sheet = SpreadsheetApp.openById(mctcConfig().sheetId).getSheets()[0];
  mctcEnsureHeaders(sheet);

  var values = sheet.getDataRange().getValues();
  var records = [];

  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!mctcRowHasValue(row)) continue;

    records.push({
      createdAt: mctcNormalizeDate(row[1] || row[0]),
      temperature: Number(row[2]),
      status: row[3] || "",
      unit: row[4] || "",
      department: row[5] || "",
      staff: row[6] || "",
      nearlyExpire: row[7] || "No",
      notes: row[8] || "",
      photo: row[9] || "",
      id: row[10] || ""
    });
  }

  records.reverse();
  return mctcApiResponse({ ok: true, records: records }, callback);
}

function doPost(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return mctcJson({ ok: true, message: "Web app is ready. Submit from the Maxicare website." });
  }

  var payload = JSON.parse(e.postData.contents || "{}");
  var action = payload.action || "save";
  var sheet = SpreadsheetApp.openById(mctcConfig().sheetId).getSheets()[0];

  mctcEnsureHeaders(sheet);

  if (action === "delete") {
    return mctcJson({ ok: true, deleted: mctcDeleteRecord(sheet, payload.id) });
  }

  if (action === "update") {
    return mctcJson({ ok: true, updated: mctcUpdateRecord(sheet, payload) });
  }

  if (action === "addDepartment") {
    return mctcJson({ ok: true, departments: mctcAddDepartment(payload.department) });
  }

  if (action === "deleteDepartment") {
    return mctcJson({ ok: true, departments: mctcDeleteDepartment(payload.department) });
  }

  var photoUrl = payload.photo ? mctcSavePhoto(payload) : "";

  sheet.appendRow([
    new Date(),
    payload.createdAt || "",
    payload.temperature || "",
    payload.status || "",
    payload.unit || "",
    payload.department || "",
    payload.staff || "",
    payload.nearlyExpire || "No",
    payload.notes || "",
    photoUrl,
    payload.id || ""
  ]);

  return mctcJson({ ok: true, photoUrl: photoUrl });
}

function mctcConfig() {
  return {
    sheetId: "13s6gsA3mF2m7bJH9dJBGx2hEteGpV51Ok4caxQ8zv3k",
    photoFolder: "Maxicare Temperature Photos",
    departmentsKey: "MCTC_DEPARTMENTS",
    defaultDepartments: ["Vaccination Room", "Pharmacy", "Pediatric Ward", "Emergency", "Laboratory"]
  };
}

function testSetup() {
  var sheet = SpreadsheetApp.openById(mctcConfig().sheetId).getSheets()[0];
  mctcEnsureHeaders(sheet);
  return "Maxicare Apps Script is ready";
}

function mctcEnsureHeaders(sheet) {
  var headers = ["Saved At", "Reading Time", "Temperature C", "Status", "Storage Unit", "Department", "Staff", "Nearly Expire", "Notes", "Photo URL", "Record ID"];
  var row = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  var hasHeader = false;

  for (var i = 0; i < row.length; i++) {
    if (row[i]) hasHeader = true;
  }

  if (!hasHeader) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
}

function mctcSavePhoto(payload) {
  var folder = mctcGetOrCreateFolder(mctcConfig().photoFolder);
  var base64 = String(payload.photo || "").replace(/^data:image\/jpeg;base64,/, "");
  var blob = Utilities.newBlob(Utilities.base64Decode(base64), "image/jpeg", "temperature-" + (payload.id || new Date().getTime()) + ".jpg");
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getUrl();
}

function mctcGetOrCreateFolder(name) {
  var folders = DriveApp.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(name);
}

function mctcFindRow(sheet, id) {
  if (!id || sheet.getLastRow() < 2) return -1;
  var ids = sheet.getRange(2, 11, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function mctcUpdateRecord(sheet, payload) {
  var row = mctcFindRow(sheet, payload.id);
  if (row === -1) return false;
  var oldPhoto = sheet.getRange(row, 10).getValue();
  var photoUrl = payload.photo && String(payload.photo).indexOf("data:image") === 0 ? mctcSavePhoto(payload) : oldPhoto;

  sheet.getRange(row, 1, 1, 11).setValues([[
    new Date(),
    payload.createdAt || "",
    payload.temperature || "",
    payload.status || "",
    payload.unit || "",
    payload.department || "",
    payload.staff || "",
    payload.nearlyExpire || "No",
    payload.notes || "",
    photoUrl || "",
    payload.id || ""
  ]]);

  return true;
}

function mctcDeleteRecord(sheet, id) {
  var row = mctcFindRow(sheet, id);
  if (row === -1) return false;
  sheet.deleteRow(row);
  return true;
}

function mctcGetDepartments() {
  var saved = PropertiesService.getScriptProperties().getProperty(mctcConfig().departmentsKey);
  if (!saved) return mctcConfig().defaultDepartments;
  try {
    var departments = JSON.parse(saved);
    return departments.length ? mctcNormalizeDepartments(departments) : mctcConfig().defaultDepartments;
  } catch (error) {
    return mctcConfig().defaultDepartments;
  }
}

function mctcAddDepartment(department) {
  var value = mctcCleanDepartment(department);
  var departments = mctcGetDepartments();
  var exists = false;

  for (var i = 0; i < departments.length; i++) {
    if (departments[i].toLowerCase() === value.toLowerCase()) exists = true;
  }

  if (value && !exists) departments.push(value);
  departments = mctcNormalizeDepartments(departments);
  PropertiesService.getScriptProperties().setProperty(mctcConfig().departmentsKey, JSON.stringify(departments));
  return departments;
}

function mctcDeleteDepartment(department) {
  var value = mctcCleanDepartment(department);
  var oldDepartments = mctcGetDepartments();
  var departments = [];
  for (var i = 0; i < oldDepartments.length; i++) {
    if (oldDepartments[i] !== value) departments.push(oldDepartments[i]);
  }
  PropertiesService.getScriptProperties().setProperty(mctcConfig().departmentsKey, JSON.stringify(departments));
  return departments;
}

function mctcCleanDepartment(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function mctcNormalizeDepartments(departments) {
  var out = [];
  for (var i = 0; i < departments.length; i++) {
    var value = mctcCleanDepartment(departments[i]);
    var exists = false;
    if (!value) continue;
    for (var j = 0; j < out.length; j++) {
      if (out[j].toLowerCase() === value.toLowerCase()) exists = true;
    }
    if (!exists) out.push(value);
  }
  out.sort();
  return out;
}

function mctcNormalizeDate(value) {
  if (value instanceof Date) return value.toISOString();
  return value ? new Date(value).toISOString() : new Date().toISOString();
}

function mctcRowHasValue(row) {
  for (var i = 0; i < row.length; i++) {
    if (row[i]) return true;
  }
  return false;
}

function mctcJson(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function mctcApiResponse(payload, callback) {
  if (callback) {
    return ContentService.createTextOutput(callback + "(" + JSON.stringify(payload) + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return mctcJson(payload);
}
