/**
 * 尚片集 Apps Script read-only API
 *
 * 2026-12-02 更新：
 * 1. 公開 API 只回傳前台用到的欄位。
 *    不再回傳：內部備註（remarks）、資料夾 ID（folderId）、相片檔名（name）、
 *    相片類型（mimeType）及相片建立／修改時間（createdAt／updatedAt）。
 * 2. 逐個相簿讀取 Drive 資料夾。單一資料夾出錯（ID 填錯、已刪除、無權限）時，
 *    只略過該相簿，其他相簿照常顯示。全部相簿都讀不到時才回報錯誤。
 * 3. 對外的錯誤訊息改為固定字句；詳細原因只寫入 Apps Script 執行記錄。
 * 4. 「封面圖片ID」留空時，封面改用資料夾內最早上載的一張相片（以前是最近修改的一張）。
 *    之後再加相片，封面不會改變。想指定封面仍然是填「封面圖片ID」。
 * 5. 新增 checkAlbums()：在編輯器手動執行，可在記錄看到每個相簿的讀取結果。
 *
 * Google Sheet 欄名、Drive 資料夾、網址參數及相片牆排序均沒有改變。
 */

const PUBLIC_ERROR_MESSAGE_ = "暫時未能讀取相簿資料，請稍後再試。";
const LATEST_PHOTO_LIMIT_DEFAULT_ = 24;
const LATEST_PHOTO_LIMIT_MAX_ = 100;
const FOLDER_READ_ATTEMPTS_ = 2;
const FOLDER_RETRY_WAIT_MS_ = 300;

function doGet(e) {
  e = e || {};
  const params = e.parameter || {};
  const action = String(params.action || "albums");

  try {
    if (action === "albums") {
      return jsonOutput_(getAlbumsData_(), e);
    }

    if (action === "photos") {
      return jsonOutput_(getPhotosByAlbumData_(params.albumId), e);
    }

    if (action === "latest" || action === "list") {
      return jsonOutput_(getLatestPhotosData_(params.limit), e);
    }

    return jsonOutput_({ ok: false, error: "Unknown action" }, e);
  } catch (error) {
    logError_("doGet(" + action + ")", error);
    return jsonOutput_({ ok: false, error: publicErrorMessage_(error) }, e);
  }
}

/* ------------------------------------------------------------------ */
/* 公開資料                                                             */
/* ------------------------------------------------------------------ */

function getAlbumsData_() {
  const albums = getPublishedAlbums_();
  const result = [];
  let skipped = 0;

  albums.forEach(function(album) {
    const photos = readAlbumPhotos_(album);

    if (!photos) {
      skipped++;
      return;
    }

    result.push(toPublicAlbum_(album, photos));
  });

  // 有公開相簿但全部讀不到：多數是 Drive 暫時故障或權限問題。
  // 回報錯誤而不是空清單，讓 Cloudflare 暫存繼續使用上一次的正常資料。
  if (albums.length > 0 && result.length === 0) {
    throw new Error("All " + albums.length + " published album folders failed to load");
  }

  result.sort(sortAlbumsByDateDesc_);

  const output = { ok: true, count: result.length, albums: result };
  if (skipped > 0) output.skipped = skipped;
  return output;
}

function getPhotosByAlbumData_(albumId) {
  const wantedId = String(albumId || "").trim();

  if (!wantedId) {
    return { ok: false, error: "Missing albumId" };
  }

  const albums = getPublishedAlbums_();
  const album = albums.find(function(item) {
    return item.albumId === wantedId;
  });

  if (!album) {
    return { ok: false, error: "Album not found" };
  }

  const photos = readAlbumPhotos_(album);

  if (!photos) {
    return { ok: false, error: PUBLIC_ERROR_MESSAGE_ };
  }

  return {
    ok: true,
    album: toPublicAlbum_(album, photos),
    count: photos.length,
    photos: photos.map(toPublicPhoto_)
  };
}

function getLatestPhotosData_(limit) {
  const albums = getPublishedAlbums_();
  let allPhotos = [];
  let loaded = 0;

  albums.forEach(function(album) {
    const photos = readAlbumPhotos_(album);
    if (!photos) return;

    loaded++;
    allPhotos = allPhotos.concat(photos.map(function(photo) {
      return {
        updatedAt: photo.updatedAt,
        publicPhoto: Object.assign(toPublicPhoto_(photo), {
          albumId: album.albumId,
          albumTitle: album.title,
          category: album.category,
          albumDescription: album.description
        })
      };
    }));
  });

  if (albums.length > 0 && loaded === 0) {
    throw new Error("All " + albums.length + " published album folders failed to load");
  }

  allPhotos.sort(function(a, b) {
    return new Date(b.updatedAt) - new Date(a.updatedAt);
  });

  const requested = Math.floor(Number(limit)) || LATEST_PHOTO_LIMIT_DEFAULT_;
  const max = Math.min(LATEST_PHOTO_LIMIT_MAX_, Math.max(1, requested));

  return {
    ok: true,
    count: allPhotos.length,
    photos: allPhotos.slice(0, max).map(function(item) {
      return item.publicPhoto;
    })
  };
}

/**
 * 相簿的公開欄位。新增欄位前先確認內容適合公開。
 * 不可加入：folderId、remarks。
 */
function toPublicAlbum_(album, photos) {
  const latestPhoto = photos[0] || null;
  const defaultCover = pickDefaultCover_(photos);

  return {
    id: album.albumId,
    albumId: album.albumId,
    title: album.title,
    category: album.category,
    dateText: album.dateText,
    description: album.description,
    coverFileId: album.coverFileId,
    coverUrl: album.coverFileId
      ? makeThumbnailUrl_(album.coverFileId)
      : defaultCover
        ? defaultCover.thumbnailUrl
        : "",
    photoCount: photos.length,
    latestUpdated: latestPhoto ? latestPhoto.updatedAt : "",
    eventDateValue: album.eventDateValue,
    featured: album.featured
  };
}

/**
 * 「封面圖片ID」留空時的預設封面：資料夾內最早上載的一張相片。
 * 新加的相片上載時間較遲，所以加相後封面不會改變。
 * 上載時間相同時按檔案 ID 排序，確保每次結果一致。
 */
function pickDefaultCover_(photos) {
  let cover = null;

  photos.forEach(function(photo) {
    if (!cover) {
      cover = photo;
      return;
    }

    const diff = new Date(photo.createdAt) - new Date(cover.createdAt);
    if (diff < 0 || (diff === 0 && photo.id < cover.id)) {
      cover = photo;
    }
  });

  return cover;
}

/**
 * 相片的公開欄位。
 * 不可加入：檔名、類型、建立／修改時間。
 */
function toPublicPhoto_(photo) {
  return {
    id: photo.id,
    thumbnailUrl: photo.thumbnailUrl,
    viewUrl: photo.viewUrl
  };
}

/* ------------------------------------------------------------------ */
/* Google Sheet                                                        */
/* ------------------------------------------------------------------ */

function getPublishedAlbums_() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty("ALBUM_SHEET_ID");
  const sheetName = props.getProperty("ALBUM_SHEET_NAME") || "Albums";

  if (!sheetId) {
    throw configError_("Missing ALBUM_SHEET_ID");
  }

  const ss = SpreadsheetApp.openById(sheetId);
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    throw configError_("Cannot find sheet: " + sheetName);
  }

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(function(h) {
    return String(h).trim();
  });

  function col(names) {
    for (let i = 0; i < names.length; i++) {
      const index = headers.indexOf(names[i]);
      if (index !== -1) return index;
    }
    return -1;
  }

  const cAlbumId = col(["相簿代號", "albumId"]);
  const cTitle = col(["相簿名稱", "title"]);
  const cFolderId = col(["資料夾ID", "folderId"]);
  const cCategory = col(["分類", "category"]);
  const cDateText = col(["活動日期", "dateText"]);
  const cDescription = col(["相簿簡介", "description"]);
  const cCoverFileId = col(["封面圖片ID", "coverFileId"]);
  const cPublished = col(["公開顯示", "published"]);
  const cFeatured = col(["精選活動", "featured"]);
  // 「內部備註」欄只供管理，Apps Script 不讀取，亦不會對外回傳。

  const required = [
    [cAlbumId, "相簿代號"],
    [cTitle, "相簿名稱"],
    [cFolderId, "資料夾ID"],
    [cCategory, "分類"],
    [cDateText, "活動日期"],
    [cDescription, "相簿簡介"],
    [cCoverFileId, "封面圖片ID"],
    [cPublished, "公開顯示"]
  ];

  required.forEach(function(item) {
    if (item[0] === -1) {
      throw configError_("Missing column: " + item[1]);
    }
  });

  return values.slice(1)
    .map(function(row) {
      const dateText = formatSheetDate_(row[cDateText]);

      return {
        albumId: String(row[cAlbumId] || "").trim(),
        title: String(row[cTitle] || "").trim(),
        folderId: String(row[cFolderId] || "").trim(),
        category: String(row[cCategory] || "").trim(),
        dateText: dateText,
        description: String(row[cDescription] || "").trim(),
        coverFileId: String(row[cCoverFileId] || "").trim(),
        published: normalizeBoolean_(row[cPublished]) ? "TRUE" : "FALSE",
        featured: cFeatured >= 0 && normalizeBoolean_(row[cFeatured]) ? "TRUE" : "FALSE",
        eventDateValue: getDateValue_(row[cDateText])
      };
    })
    .filter(function(album) {
      return album.albumId && album.title && album.folderId && album.published === "TRUE";
    })
    .sort(sortAlbumsByDateDesc_);
}

/* ------------------------------------------------------------------ */
/* Google Drive                                                        */
/* ------------------------------------------------------------------ */

/**
 * 讀取一個相簿的相片；讀不到時回傳 null（不會拋出錯誤），並把原因寫入執行記錄。
 * Drive 偶然會暫時失敗，所以先重試一次。
 */
function readAlbumPhotos_(album) {
  let lastError = null;

  for (let attempt = 1; attempt <= FOLDER_READ_ATTEMPTS_; attempt++) {
    try {
      return getImagesFromFolder_(album.folderId);
    } catch (error) {
      lastError = error;
      if (attempt < FOLDER_READ_ATTEMPTS_) {
        Utilities.sleep(FOLDER_RETRY_WAIT_MS_);
      }
    }
  }

  logError_("相簿 " + album.albumId + "「" + album.title + "」的資料夾讀取失敗，已略過", lastError);
  return null;
}

/**
 * 內部用：回傳資料夾第一層的圖片，按修改時間由新到舊排序。
 * createdAt／updatedAt 只供內部揀封面及排序，對外輸出前必須經 toPublicPhoto_() 篩走。
 */
function getImagesFromFolder_(folderId) {
  const folder = DriveApp.getFolderById(folderId);
  const files = folder.getFiles();
  const photos = [];

  while (files.hasNext()) {
    const file = files.next();
    const mimeType = String(file.getMimeType() || "");

    if (mimeType.indexOf("image/") !== 0) continue;

    const fileId = file.getId();

    photos.push({
      id: fileId,
      createdAt: file.getDateCreated().toISOString(),
      updatedAt: file.getLastUpdated().toISOString(),
      thumbnailUrl: makeThumbnailUrl_(fileId),
      viewUrl: "https://drive.google.com/file/d/" + fileId + "/view"
    });
  }

  photos.sort(function(a, b) {
    return new Date(b.updatedAt) - new Date(a.updatedAt);
  });

  return photos;
}

function makeThumbnailUrl_(fileId) {
  return "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w1200";
}

/* ------------------------------------------------------------------ */
/* 輸出及錯誤處理                                                        */
/* ------------------------------------------------------------------ */

function jsonOutput_(data, e) {
  const json = JSON.stringify(data);
  const callback = e && e.parameter ? String(e.parameter.callback || "") : "";

  if (callback && isValidCallbackName_(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + json + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function isValidCallbackName_(name) {
  return /^[A-Za-z_$][0-9A-Za-z_$]*(\.[A-Za-z_$][0-9A-Za-z_$]*)*$/.test(name);
}

/** 設定類錯誤（欠欄名、欠 Sheet）：訊息不含敏感資料，可以直接顯示給管理員看。 */
function configError_(message) {
  const error = new Error(message);
  error.isPublicMessage = true;
  return error;
}

function publicErrorMessage_(error) {
  return error && error.isPublicMessage === true ? error.message : PUBLIC_ERROR_MESSAGE_;
}

function logError_(context, error) {
  const detail = error && error.stack ? error.stack : String(error);
  console.error(context + "：" + detail);
}

/* ------------------------------------------------------------------ */
/* 工具                                                                 */
/* ------------------------------------------------------------------ */

function normalizeBoolean_(value) {
  if (value === true) return true;
  const text = String(value || "").trim().toUpperCase();
  return text === "TRUE" || text === "是" || text === "YES" || text === "Y" || text === "1";
}

function getDateValue_(value) {
  if (value instanceof Date) return value.getTime();

  const raw = String(value || "").trim();
  if (!raw) return 0;

  const yyyyMmDd = raw.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (yyyyMmDd) return new Date(Number(yyyyMmDd[1]), Number(yyyyMmDd[2]) - 1, Number(yyyyMmDd[3])).getTime();

  const ddMmYyyy = raw.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if (ddMmYyyy) return new Date(Number(ddMmYyyy[3]), Number(ddMmYyyy[2]) - 1, Number(ddMmYyyy[1])).getTime();

  const zhDate = raw.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (zhDate) return new Date(Number(zhDate[1]), Number(zhDate[2]) - 1, Number(zhDate[3])).getTime();

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

function formatSheetDate_(value) {
  const timestamp = getDateValue_(value);
  if (!timestamp) return String(value || "").trim();
  const date = new Date(timestamp);
  return date.getFullYear() + "-" + pad_(date.getMonth() + 1) + "-" + pad_(date.getDate());
}

function pad_(value) {
  return String(value).padStart(2, "0");
}

function sortAlbumsByDateDesc_(a, b) {
  return Number(b.eventDateValue || 0) - Number(a.eventDateValue || 0);
}

/* ------------------------------------------------------------------ */
/* 只在 Apps Script 編輯器手動執行（不會經網址對外提供）                      */
/* ------------------------------------------------------------------ */

/** 首次設定或更改權限後執行一次，用來授權讀取 Sheet 及 Drive。 */
function authorizeSetup() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty("ALBUM_SHEET_ID");
  const sheetName = props.getProperty("ALBUM_SHEET_NAME") || "Albums";

  if (!sheetId) {
    throw new Error("Missing ALBUM_SHEET_ID");
  }

  const ss = SpreadsheetApp.openById(sheetId);
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error("Cannot find sheet: " + sheetName);
  }

  const values = sheet.getDataRange().getValues();
  const albums = getPublishedAlbums_();

  Logger.log("Sheet name: " + sheet.getName());
  Logger.log("Rows: " + values.length);
  Logger.log("Published albums: " + albums.length);

  if (albums.length > 0) {
    const folder = DriveApp.getFolderById(albums[0].folderId);
    Logger.log("First album folder: " + folder.getName());
    Logger.log("Drive files iterator ready: " + folder.getFiles().hasNext());
  }
}

/**
 * 逐個檢查公開相簿的資料夾。網站少了某個相簿時，執行這個再看「執行記錄」。
 */
function checkAlbums() {
  const albums = getPublishedAlbums_();
  let failed = 0;

  Logger.log("公開相簿數目：" + albums.length);

  albums.forEach(function(album) {
    try {
      const photos = getImagesFromFolder_(album.folderId);
      const coverNote = album.coverFileId ? "已指定封面" : "未指定封面（用最早上載的相片）";
      Logger.log("正常　" + album.albumId + "　" + album.title + "　" + photos.length + " 張相片　" + coverNote);
    } catch (error) {
      failed++;
      Logger.log("失敗　" + album.albumId + "　" + album.title + "　原因：" + (error && error.message ? error.message : error));
    }
  });

  Logger.log(failed === 0 ? "全部相簿正常。" : "有 " + failed + " 個相簿讀取失敗，請檢查「資料夾ID」及資料夾權限。");
}
