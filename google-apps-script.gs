function maxicareConfig() {
  return {
    sheetId: "13s6gsA3mF2m7bJH9dJBGx2hEteGpV51Ok4caxQ8zv3k",
    photoFolder: "Maxicare Temperature Photos",
    departmentsKey: "MAXICARE_DEPARTMENTS",
    defaultDepartments: ["Vaccination Room", "Pharmacy", "Pediatric Ward", "Emergency", "Laboratory"],
  };
}

function doGet(e) {
  var action = e && e.parameter ? e.parameter.action : "";
  var callback = e && e.parameter ? e.parameter.callback : "";

  if (action === "departments") {
    return apiResponse({ ok: true, departments: getDepartments() }, callback);
  }

  if (action !== "list") {
    return apiResponse({ ok: true, message: "Maxicare temperature API is running." }, callback);
  }

  var spreadsheet = SpreadsheetApp.openById(maxicareConfig().sheetId);
  var sheet = spreadsheet.getSheets()[0];
  ensureHeaders(sheet);

  var values = sheet.getDataRange().getValues();
  var records = [];

  for (var i = 1; i < values.length; i += 1) {
    var row = values[i];
    if (!rowHasValue(row)) continue;

    records.push({
      createdAt: normalizeDate(row[1] || row[0]),
      temperature: Number(row[2]),
      status: row[3] || "",
      unit: row[4] || "",
      department: row[5] || "",
      staff: row[6] || "",
      notes: row[7] || "",
      photo: row[8] || "",
      id: row[9] || "",
    });
  }

  records.reverse();
  return apiResponse({ ok: true, records: records }, callback);
}

function doPost(e) {
  var payload = JSON.parse(e.postData.contents || "{}");
  var action = payload.action || "save";
  var spreadsheet = SpreadsheetApp.openById(maxicareConfig().sheetId);
  var sheet = spreadsheet.getSheets()[0];

  ensureHeaders(sheet);

  if (action === "delete") {
    return jsonResponse({ ok: true, deleted: deleteRecordById(sheet, payload.id) });
  }

  if (action === "addDepartment") {
    return jsonResponse({ ok: true, departments: addDepartment(payload.department) });
  }

  if (action === "deleteDepartment") {
    return jsonResponse({ ok: true, departments: deleteDepartment(payload.department) });
  }

  if (action === "update") {
    return jsonResponse({ ok: true, updated: updateRecordById(sheet, payload) });
  }

  var photoUrl = payload.photo ? savePhoto(payload) : "";

  sheet.appendRow([
    new Date(),
    payload.createdAt || "",
    payload.temperature || "",
    payload.status || "",
    payload.unit || "",
    payload.department || "",
    payload.staff || "",
    payload.notes || "",
    photoUrl,
    payload.id || "",
  ]);

  return jsonResponse({ ok: true, photoUrl: photoUrl });
}

function ensureHeaders(sheet) {
  var headers = [
    "Saved At",
    "Reading Time",
    "Temperature C",
    "Status",
    "Storage Unit",
    "Department",
    "Staff",
    "Notes",
    "Photo URL",
    "Record ID",
  ];
  var existingHeaders = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  var hasHeaders = false;

  for (var i = 0; i < existingHeaders.length; i += 1) {
    if (existingHeaders[i]) {
      hasHeaders = true;
      break;
    }
  }

  if (!hasHeaders) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
}

function savePhoto(payload) {
  var folder = getOrCreateFolder(maxicareConfig().photoFolder);
  var base64 = String(payload.photo || "").replace(/^data:image\/jpeg;base64,/, "");
  var blob = Utilities.newBlob(
    Utilities.base64Decode(base64),
    "image/jpeg",
    "temperature-" + (payload.id || new Date().getTime()) + ".jpg"
  );
  var file = folder.createFile(blob);

  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getUrl();
}

function getOrCreateFolder(name) {
  var folders = DriveApp.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(name);
}

function findRowByRecordId(sheet, recordId) {
  if (!recordId) return -1;

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  var ids = sheet.getRange(2, 10, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i += 1) {
    if (String(ids[i][0]) === String(recordId)) {
      return i + 2;
    }
  }

  return -1;
}

function updateRecordById(sheet, payload) {
  var row = findRowByRecordId(sheet, payload.id);
  if (row === -1) return false;

  var existingPhotoUrl = sheet.getRange(row, 9).getValue();
  var photoUrl = payload.photo && String(payload.photo).indexOf("data:image") === 0
    ? savePhoto(payload)
    : existingPhotoUrl;

  sheet.getRange(row, 1, 1, 10).setValues([[
    new Date(),
    payload.createdAt || "",
    payload.temperature || "",
    payload.status || "",
    payload.unit || "",
    payload.department || "",
    payload.staff || "",
    payload.notes || "",
    photoUrl || "",
    payload.id || "",
  ]]);

  return true;
}

function deleteRecordById(sheet, recordId) {
  var row = findRowByRecordId(sheet, recordId);
  if (row === -1) return false;

  sheet.deleteRow(row);
  return true;
}

function getDepartments() {
  var saved = PropertiesService.getScriptProperties().getProperty(maxicareConfig().departmentsKey);
  if (!saved) return maxicareConfig().defaultDepartments;

  try {
    var departments = JSON.parse(saved);
    return departments.length ? normalizeDepartments(departments) : maxicareConfig().defaultDepartments;
  } catch (error) {
    return maxicareConfig().defaultDepartments;
  }
}

function saveDepartments(departments) {
  PropertiesService.getScriptProperties().setProperty(maxicareConfig().departmentsKey, JSON.stringify(departments));
}

function addDepartment(department) {
  var value = normalizeDepartmentName(department);
  var departments = getDepartments();
  var exists = false;

  for (var i = 0; i < departments.length; i += 1) {
    if (departments[i].toLowerCase() === value.toLowerCase()) {
      exists = true;
      break;
    }
  }

  if (value && !exists) {
    departments.push(value);
    departments = normalizeDepartments(departments);
    saveDepartments(departments);
  }

  return departments;
}

function deleteDepartment(department) {
  var value = normalizeDepartmentName(department);
  var existing = getDepartments();
  var departments = [];

  for (var i = 0; i < existing.length; i += 1) {
    if (existing[i] !== value) {
      departments.push(existing[i]);
    }
  }

  saveDepartments(departments);
  return departments;
}

function normalizeDepartmentName(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function normalizeDepartments(departments) {
  var normalized = [];

  for (var i = 0; i < departments.length; i += 1) {
    var value = normalizeDepartmentName(departments[i]);
    var exists = false;

    if (!value) continue;

    for (var j = 0; j < normalized.length; j += 1) {
      if (normalized[j].toLowerCase() === value.toLowerCase()) {
        exists = true;
        break;
      }
    }

    if (!exists) normalized.push(value);
  }

  normalized.sort();
  return normalized;
}

function normalizeDate(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return value ? new Date(value).toISOString() : new Date().toISOString();
}

function rowHasValue(row) {
  for (var i = 0; i < row.length; i += 1) {
    if (row[i]) return true;
  }

  return false;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function apiResponse(payload, callback) {
  if (callback) {
    return ContentService
      .createTextOutput(callback + "(" + JSON.stringify(payload) + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return jsonResponse(payload);
}
