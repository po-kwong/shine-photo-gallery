window.GALLERY_CONFIG = {
  schoolNameZh: "香海正覺蓮社佛教普光學校",
  schoolNameEn: "HHCKLA Buddhist Po Kwong School",
  logoUrl: "./assets/school-logo.png",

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
  apiMode: "jsonp",

  // 2026-12：相簿資料先讀 Cloudflare 暫存（快好多），讀唔到就自動改讀上面 apiBaseUrl 的原 Apps Script。
  // 想停用暫存：把下面改為 "" 即可。
  cacheApiBaseUrl: "https://shine-online-shop.pages.dev/api/albums",
  cacheTimeoutMs: 6000
};
