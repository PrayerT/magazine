# NASA Spinoff 2026 — HTML5 Flipbook Magazine

A pure vanilla HTML / CSS / JavaScript interactive online flipbook magazine reader (similar to Yunzhan365), showcasing the public-domain **NASA Spinoff 2026 (50th Anniversary Edition)** 128-page square magazine.

## Features
- **Realistic Page Turning**: Powered by MIT-licensed [StPageFlip](https://github.com/Nodlik/StPageFlip) (`vendor/page-flip.browser.js` bundled locally, zero CDN dependency).
- **128 Pre-sliced WebP Pages + Lazy Loading**: Instant startup with nearby-page preloading (`pages/p001.webp`–`p128.webp`) and lightweight thumbnails (`thumbs/t001.webp`–`t128.webp`).
- **Full Reader Chrome**:
  - Table of Contents (`目录`) drawer with active chapter tracking
  - Instant Full-Text Search (`全文搜索`) across all 128 pages with highlighted snippets
  - 128-page Thumbnails Gallery (`缩略图`)
  - Zoom (`100%`–`225%`) & drag-to-pan, Single / Double spread toggle, Auto-flip, Web Audio synthesized paper-flip sound, Fullscreen, URL hash deep-linking (`#p=32`), and 44 clickable link hotspots preserved from the original PDF.

## Source & License
- Magazine content: [NASA Spinoff 2026](https://spinoff.nasa.gov/) (Public Domain, U.S. Government work).
- Reader code: MIT License.
