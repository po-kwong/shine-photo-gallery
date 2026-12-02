window.GALLERY_CONFIG = {
  schoolNameZh: "香海正覺蓮社佛教普光學校",
  schoolNameEn: "HHCKLA Buddhist Po Kwong School",
  // 頁首校徽用細檔（8 KB）；原圖 school-logo.png（886 KB）保留在 assets/ 但網頁不再載入。
  logoUrl: "./assets/school-logo-160.png",

  siteTitle: "尚片集",
  siteSubtitle: "記錄學生的學習歷程，見證每一次參與、嘗試與進步。",

  // 2026-05 更新：
  // 欄 D「分類」是唯一分流欄位。
  // 分類 = 焦點活動 → 首頁主打
  // 分類 = 活動回顧 → 活動回顧頁
  // 不再需要欄 I「精選活動」。
  focusCategory: "焦點活動",
  reviewCategory: "活動回顧",
  categories: ["焦點活動", "活動回顧"],

  footerText: "HHCKLA Buddhist Po Kwong School",

  apiBaseUrl: "https://script.google.com/macros/s/AKfycbweWhhG7sU71NkdAEL96nueluw5uJ7lOw9v0n3fGnhPmGZZvrN7NUfJeDGwtuFB5aiO/exec",
  // 讀取方式：一律先用 fetch；"jsonp" 表示 fetch 讀唔到 Apps Script 時，最後再用舊 JSONP 方式試一次。
  apiMode: "jsonp",

  // 2026-12：相簿資料先讀 Cloudflare 暫存（快好多）。
  // 暫存 cacheHedgeMs 毫秒內未回覆或失敗，就同時直接讀上面 apiBaseUrl 的原 Apps Script，邊個先有資料用邊個。
  // 想停用暫存：把 cacheApiBaseUrl 改為 "" 即可。
  cacheApiBaseUrl: "https://shine-online-shop.pages.dev/api/albums",
  cacheHedgeMs: 2500,

  // 相片用 Google 較細的 WebP 縮圖（按螢幕闊度揀）；讀唔到會自動退回原本的 Drive 縮圖。
  // 想停用：改為 false。
  responsiveImages: true
};
