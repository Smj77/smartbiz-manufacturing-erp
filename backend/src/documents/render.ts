import Handlebars from "handlebars";
import { chromium } from "playwright-core";
import { Model } from "./data";

const template = Handlebars.compile(`<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
@page{size:A4 {{s.orientation}};margin:14mm 11mm 18mm}
*{box-sizing:border-box} body{margin:0;color:#162c41;font:{{size}}pt/1.4 Arial,sans-serif;overflow-wrap:anywhere;--brand:{{s.color}};--space:{{space}}mm}
@media screen{html{background:#e7ecf2;padding:12px}body{background:white;margin:auto;width:{{width}}mm;min-height:{{height}}mm;padding:14mm 11mm;box-shadow:0 2px 9px #1232}}
@media print{.screen{display:none}body{print-color-adjust:exact}}
header,.pair,.sign{display:flex;gap:5mm;justify-content:space-between}
header{border-top:1.4mm solid var(--brand);padding:var(--space) 0;border-bottom:1px solid #bbc8d5}
header img{max-width:30mm;max-height:19mm;object-fit:contain}
h1,h2,h3,p{margin:0}h1,h2,h3,strong{color:var(--brand)}h1{font-size:16pt}h2{font-size:13pt}h3{font-size:8pt;text-transform:uppercase;letter-spacing:.7px}
.pair{margin:var(--space) 0}.pair>div{flex:1;min-width:0}.right{text-align:right;max-width:42%}
table{width:100%;border-collapse:collapse;font-size:90%;table-layout:fixed;font-variant-numeric:tabular-nums}
thead{display:table-header-group;background:var(--brand);color:white}td,th{padding:{{cell}}mm .8mm;text-align:right;border-bottom:1px solid #dae3ea}
td{vertical-align:top}td:first-child,th:first-child{text-align:center}td:nth-child(2),th:nth-child(2){text-align:left}tbody tr:nth-child(even){background:#f3f7fa}
tr,header,.sign,.totals{break-inside:avoid}.totals{min-width:64mm}.totals p{display:flex;justify-content:space-between;gap:3mm}
.grand{border-top:1px solid var(--brand);padding-top:2mm;margin-top:2mm;font-size:115%;color:var(--brand);font-weight:bold}
.pre{white-space:pre-line;margin:2mm 0}.sign{border-top:1px solid #bbc8d5;margin-top:5mm;padding-top:3mm;text-align:right;display:block}
.mark{position:fixed;top:42%;left:0;width:100%;text-align:center;transform:rotate(-32deg);color:#a8282822;font-size:56pt;font-weight:bold;pointer-events:none}
</style></head><body>
{{#if watermark}}<div class="mark">{{watermark}}</div>{{/if}}
<header>{{#if s.logo}}<img src="{{s.logo}}" alt="">{{/if}}
<div style="flex:1"><h2>{{company}}</h2><div class="pre">{{address}}</div>{{registration}}<br>{{contact}}<br>{{s.header}}</div>
<div class="right"><h1>{{title}}</h1><b>{{number}}</b><br>{{date}} · {{status}}<br>{{currency}}</div></header>
<div class="pair"><div><h3>{{partyLabel}}</h3><b>{{party}}</b><div class="pre">{{partyAddress}}</div>{{partyContact}}{{#if gstin}}<br>GSTIN {{gstin}}{{/if}}</div>
{{#if bill}}<div><h3>Bill to</h3>{{bill}}</div>{{/if}}{{#if ship}}<div><h3>Ship to</h3>{{ship}}</div>{{/if}}</div>
<p class="pre">{{#if reference}}Reference: {{reference}} &nbsp; {{/if}}{{#if buyer}}Buyer: {{buyer}} &nbsp; {{/if}}{{#if expected}}Expected: {{expected}} &nbsp; {{/if}}{{shipping}}</p>
<table><thead><tr><th width="4%">#</th><th width="24%">Item / Description</th><th width="7%">Unit</th><th width="9%">Qty</th><th>Price</th><th>Discount</th><th>Taxable</th><th>Tax</th><th>Total</th></tr></thead>
<tbody>{{#each items}}<tr><td>{{index}}</td><td><b>{{code}}</b><br>{{name}}</td><td>{{unit}}</td><td>{{qty}}</td><td>{{price}}</td><td>{{discount}}</td><td>{{taxable}}</td><td>{{tax}}<br>{{percent}}%</td><td>{{total}}</td></tr>{{/each}}</tbody></table>
<div class="pair"><div><h3>Amount in words</h3><b>{{words}}</b>
{{#if payment}}<p class="pre"><strong>Payment terms</strong> {{payment}}</p>{{/if}}
{{#if delivery}}<p class="pre"><strong>Delivery terms</strong> {{delivery}}</p>{{/if}}</div>
<section class="totals"><p>Subtotal <b>{{gross}}</b></p><p>Discount <b>{{discount}}</b></p><p>Taxable value <b>{{taxable}}</b></p><p>Tax <b>{{tax}}</b></p>{{#if adjustment}}<p>Rounding adjustment <b>{{adjustment}}</b></p>{{/if}}<p class="grand">Total {{currency}} <b>{{total}}</b></p></section></div>
{{#if notes}}<h3>Notes</h3><p class="pre">{{notes}}</p>{{/if}}
{{#if s.terms}}<h3>Terms and conditions</h3><p class="pre">{{s.terms}}</p>{{/if}}
<div class="sign">For <b>{{company}}</b><br><br><br>{{s.signature}}</div>
<p class="screen">{{s.footer}}</p></body></html>`);
export function html(m: Model) {
  const compact = m.s.layout === "Compact",
    wide = m.s.orientation === "landscape";
  return template({
    ...m,
    cell: compact ? 1 : 1.7,
    size: compact ? 8 : 9.5,
    space: compact ? 2 : 4,
    width: wide ? 297 : 210,
    height: wide ? 210 : 297,
  });
}
let active = 0;
export async function pdf(source: string, m: {s:{footer:string}}) {
  if (active >= 2) throw Error("Renderer busy");
  active++;
  try {
    const browser = await chromium.launch({
      channel: process.env.CHROMIUM_PATH ? undefined : process.platform === "win32" ? "msedge" : undefined,
      executablePath: process.env.CHROMIUM_PATH,
      chromiumSandbox: true,
      timeout: 20000,
    });
    try {
      const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
      await page.route("**/*", (r) => r.abort());
      await page.setContent(source, { timeout: 12000 });
      return await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: `<div style="font:9px Arial;color:#52657a;margin:0 11mm;width:100%;display:flex;justify-content:space-between"><span>${Handlebars.escapeExpression(m.s.footer)}</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      });
    } finally {
      await browser.close();
    }
  } finally {
    active--;
  }
}
