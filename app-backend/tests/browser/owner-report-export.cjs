// Production browser export smoke test. Uses local fixtures, no real database.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const express = require('express');
const { browserDriver, sleep } = require('./browser-driver.cjs');
const workbookPackage = path.resolve(__dirname, '../../../app-ui/node_modules/@office-kit/xlsx');
const workbookExports = JSON.parse(fs.readFileSync(path.join(workbookPackage, 'package.json'), 'utf8')).exports;
const importWorkbook = (entry) => import(pathToFileURL(path.join(workbookPackage, workbookExports[entry].import)).href);
const assets = path.resolve('../app-ui/dist/app-ui/browser');
const output = path.resolve('artifacts/owner-report-export');
fs.mkdirSync(output, { recursive: true });
const now = new Date(), month = new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 7);
const payment = (id, payment_for, amount, extra = {}) => ({ id, boarding_house_id: 1, amount, payment_for, payment_status: 'paid', created_at: now.toISOString(), ...extra });
const payments = [payment(1, 'rent', 1500.25), payment(2, 'utility', 500.5), payment(3, 'other', 100), payment(4, 'reservation', 250), payment(5, 'deposit', 2000), payment(6, 'reservation', 500, {stay_type:'transient'}), payment(7, 'transient_balance', 1000, {stay_type:'transient'}), payment(8, 'utility', 9999, {payment_status:'pending'}), payment(9, 'utility', 9999, {payment_status:'refunded'}), payment(10, 'utility', 9999, {gateway_livemode:false})];
const previous = new Date(month + '-10T04:00:00Z'); previous.setUTCMonth(previous.getUTCMonth() - 1);
payments.push(payment(11, 'rent', 5500, { paid_at: previous.toISOString() }));
let emptyPayments = false;
const account = { id: 1, role: 'owner', full_name: 'Report Owner', email: 'owner@example.test', is_active: true, email_verified_at: now.toISOString(), owner_verification_status: 'approved' };
const app = express(); app.use(express.json());
app.use('/api', (req, res) => {
  if (req.path === '/auth/session' || req.path === '/auth/activity') return res.json({ user: account, accessToken: 'local-export-fixture' });
  if (req.path === '/auth/me') return res.json({ user: account, permissions: [] });
  if (req.path === '/boarding-houses/mine') return res.json([{ id: 1, name: 'Garden House', status: 'approved', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan' }]);
  if (req.path === '/rooms/mine') return res.json([{ id: 1, boarding_house_id: 1, boarding_house_name: 'Garden House', room_number: '101', room_type: 'bedspace', monthly_rate: 1500, capacity: 5, available_slots: 3, status: 'available', image_urls: [] }]);
  if (req.path === '/payments') return res.json(emptyPayments ? [] : payments);
  return res.json([]);
});
app.use(express.static(assets));
app.get('/{*path}', (_req, res) => res.sendFile(path.join(assets, 'index.html')));
(async () => {
  let server, driver;
  try {
    const [{ fromArrayBuffer, loadWorkbook }, { getSheet, sheetNames }, { getCellByCoord }, { getCellFill }] =
      await Promise.all(['./io', './workbook', './worksheet', './styles'].map(importWorkbook));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    driver = await browserDriver({ downloads: output });
    const base = 'http://kalirent.test:' + server.address().port;
    for (const [width, height] of [[1440, 900], [1366, 650], [390, 844], [320, 740]]) {
      const downloads = fs.mkdtempSync(path.join(output, width + '-download-'));
      await driver.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
      await driver.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 850 });
      await driver.navigate(base + '/dashboard'); await driver.ready('app-owner-overview .export');
      for (let i = 0; i < 100 && await driver.evaluate('document.querySelector("app-owner-overview .export").disabled'); i++) await sleep(100);
      await sleep(400);
      await driver.evaluate('document.querySelector(".tutorial-dialog[open] .tutorial-close")?.click()');
      assert(await driver.evaluate('!document.querySelector("app-owner-overview .export").disabled'), 'Export becomes available after data loads');
      assert(await driver.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'No horizontal overflow');
      const financial = await driver.evaluate('document.querySelector(".financial-panel").textContent');
      assert(financial.includes('Utilities collected') && financial.includes('500.50'), 'Utilities have a separate category');
      assert(financial.includes('Other collections') && financial.includes('100.00'), 'Other payments remain distinct');
      assert(financial.includes('Reservation advances') && financial.includes('250.00'), 'Reservation advances remain distinct');
      assert(!financial.includes('Income collected'), 'Collections are not described as earnings');
      assert(await driver.evaluate('document.querySelectorAll(".legend span").length === 4'), 'Chart has four distinct collection categories');
      if (width > 850) {
        assert(await driver.evaluate('document.documentElement.scrollHeight <= innerHeight + 1'), 'Desktop overview fits the viewport');
      }
      fs.writeFileSync(path.join(output, width + '-overview.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await driver.evaluate('document.querySelector("app-owner-collection-trend").scrollIntoView({block:"center"})');
      assert(await driver.evaluate('document.querySelectorAll(".chart-axis > span").length === 5'), 'Chart has a readable peso axis');
      assert(await driver.evaluate('document.querySelector(".month-breakdown").textContent.includes("3,850.75")'), 'Selected month shows its exact total');
      assert(await driver.evaluate('document.querySelector(".month-breakdown").textContent.includes("Month to date")'), 'Partial current month is identified');
      const geometry = await driver.evaluate(`(() => {
        const chart = document.querySelector('app-owner-collection-trend'), bounds = chart.getBoundingClientRect();
        const months = chart.querySelectorAll('.chart-column');
        const previousRent = months[4].querySelector('.bar.rent').getBoundingClientRect();
        const bars = [...months[5].querySelectorAll('.bar')].map(el => el.getBoundingClientRect());
        return { height: bounds.height, overflow: chart.scrollWidth > chart.clientWidth,
          ratios: bars.map(bar => bar.height / previousRent.height),
          grouped: bars.every((bar,i) => bar.width > 0 && Math.abs(bar.bottom - previousRent.bottom) < 1 && (!i || bar.left > bars[i-1].right)),
          contained: [...chart.querySelectorAll('.chart-value, .chart-label, .month-breakdown')].every(el => { const r = el.getBoundingClientRect(); return !r.width || (r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1); }) };
      })()`);
      assert(!geometry.overflow && geometry.contained, 'Chart labels and breakdown stay inside the card');
      assert(geometry.grouped, 'Collection categories sit side by side on the same baseline');
      assert.equal(geometry.ratios.length, 4);
      [3000.25, 500.5, 100, 250].forEach((amount, i) =>
        assert(Math.abs(geometry.ratios[i] - amount / 5500) < 0.01, 'Bar heights reflect individual categories'));
      fs.writeFileSync(path.join(output, width + '-chart.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await driver.click('.chart-column:nth-child(5)');
      assert(await driver.evaluate('document.querySelector(".month-breakdown").textContent.includes("5,500")'), 'Selecting a prior month updates the breakdown');
      await driver.evaluate('document.querySelector(".chart-column:nth-child(5)").dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))');
      assert(await driver.evaluate('document.querySelector(".chart-column").getAttribute("aria-pressed") === "true" && document.querySelector(".breakdown-heading").textContent.includes("₱0")'), 'Keyboard selection supports zero months');
      await driver.click('.chart-column:nth-child(6)');
      await driver.click('app-owner-overview .export');
      let downloaded;
      for (let i = 0; i < 150; i++) {
        const candidates = fs.readdirSync(downloads).filter(name => name.endsWith('.xlsx'));
        if (candidates.length) { downloaded = path.join(downloads, candidates[0]); break; }
        await sleep(100);
      }
      assert(downloaded, 'Production browser generates an XLSX download');
      const workbook = await loadWorkbook(fromArrayBuffer(fs.readFileSync(downloaded)));
      const cell = (sheet, coord) => getCellByCoord(getSheet(workbook, sheet), coord);
      assert.deepEqual(sheetNames(workbook), ['Overview', 'Properties', 'Collection trend']);
      assert.equal(cell('Overview', 'A6').value, 3850.75);
      assert.equal(cell('Overview', 'C6').value, 2000);
      assert.equal(cell('Overview', 'E6').value, 5850.75);
      assert.equal(cell('Overview', 'C11').value, 500.5);
      assert.equal(cell('Properties', 'F6').value, 500.5);
      assert.equal(cell('Properties', 'J6').value, 5850.75);
      assert.equal(cell('Collection trend', 'F11').value, 3850.75);
      assert.equal(cell('Properties', 'A6').value, 'Garden House');
      assert.equal(getCellFill(workbook, cell('Overview', 'A1')).fgColor.rgb, 'FF155E59');
      assert.equal(workbook.bookViews[0].activeTab, 0);
      await driver.click('.property-report-trigger'); await driver.ready('.report-dialog[open] .excel-download');
      assert(await driver.evaluate(`(() => {
        const footer = document.querySelector('.report-dialog[open] .report-export');
        const buttons = [...footer.querySelectorAll('button')];
        return buttons.length === 1 && buttons[0].textContent.trim() === 'Download Excel'
          && footer.scrollWidth <= footer.clientWidth;
      })()`), 'Property performance shows one Excel download button that fits the dialog');
      await driver.click('.report-dialog[open] .excel-download');
      const propertyFile = path.join(downloads, 'KALIrent-property-performance-' + month + '.xlsx');
      for (let i = 0; i < 100 && !fs.existsSync(propertyFile); i++) await sleep(100);
      const propertyBook = await loadWorkbook(fromArrayBuffer(fs.readFileSync(propertyFile)));
      assert.equal(sheetNames(propertyBook)[propertyBook.bookViews[0].activeTab], 'Properties');
      const sheet = getSheet(propertyBook, 'Properties');
      assert.equal(getCellByCoord(sheet, 'A1').value, 'KALIrent | Property performance');
      assert.equal(getCellFill(propertyBook, getCellByCoord(sheet, 'A1')).fgColor.rgb, 'FF155E59');
      for (const [address, value] of Object.entries({ A4: 3850.75, E4: 2000, H4: 5850.75, E6: 3000.25, F6: 500.5, J7: 5850.75 })) {
        assert.equal(getCellByCoord(sheet, address).value, value, 'Property report ' + address);
      }
      fs.writeFileSync(path.join(output, width + '-report.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await driver.click('.report-dialog[open] .dialog-close');
      await driver.click('.chart-data-trigger'); await driver.ready('.report-dialog[open] .chart-data table');
      assert(await driver.evaluate('document.querySelectorAll(".chart-data thead th").length === 6'), 'Chart data includes all collection categories and total');
      assert(await driver.evaluate('document.querySelector(".report-dialog").scrollWidth <= document.querySelector(".report-dialog").clientWidth'), 'Chart table does not overflow its dialog');
      assert(await driver.evaluate('document.querySelector(".period-summary strong").textContent.includes("9,350.75")'), 'Period summary reconciles across all six months');
      assert(await driver.evaluate('!document.querySelector(".collection-notes").open'), 'Long report notes start collapsed');
      const monthlyLayout = await driver.evaluate(`(() => {
        const dialog = document.querySelector('.report-dialog'), r = dialog.getBoundingClientRect();
        const body = dialog.querySelector('.collection-dialog-body');
        const close = dialog.querySelector('.dialog-close').getBoundingClientRect();
        return { fits: r.top >= 0 && r.bottom <= innerHeight + 1,
          closeVisible: close.top >= r.top && close.bottom <= r.bottom,
          mobile: getComputedStyle(dialog.querySelector('.month-cards')).display !== 'none',
          noOverflow: body.scrollWidth <= body.clientWidth,
          footerVisible: dialog.querySelector('.report-export').getBoundingClientRect().bottom <= r.bottom };
      })()`);
      assert(monthlyLayout.fits && monthlyLayout.closeVisible && monthlyLayout.noOverflow && monthlyLayout.footerVisible, 'Monthly dialog fits with visible close and export controls');
      assert.equal(monthlyLayout.mobile, width <= 700, 'Layout changes from table to month cards on phones');
      if (width <= 700) {
        assert(await driver.evaluate('document.querySelector(".month-card").open && document.querySelector(".month-card summary strong").textContent.includes("3,850.75")'), 'Newest month starts expanded with its exact total');
        assert(await driver.evaluate('[...document.querySelectorAll(".month-card")].every(el => el.scrollWidth <= el.clientWidth)'), 'Month cards do not overflow on narrow phones');
      }
      fs.writeFileSync(path.join(output, width + '-monthly.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      assert.equal(await driver.evaluate('document.querySelector(".report-dialog[open] .report-export").textContent.trim()'), 'Download Excel');
      await driver.click('.report-dialog[open] .excel-download');
      const monthlyFile = path.join(downloads, 'KALIrent-monthly-collections-' + month + '.xlsx');
      for (let i = 0; i < 100 && !fs.existsSync(monthlyFile); i++) await sleep(100);
      const monthlyBook = await loadWorkbook(fromArrayBuffer(fs.readFileSync(monthlyFile)));
      assert.deepEqual(sheetNames(monthlyBook), ['Overview', 'Properties', 'Collection trend']);
      assert.equal(sheetNames(monthlyBook)[monthlyBook.bookViews[0].activeTab], 'Collection trend');
      assert.equal(getCellByCoord(getSheet(monthlyBook, 'Overview'), 'A6').value, 3850.75);
      assert.equal(getCellByCoord(getSheet(monthlyBook, 'Properties'), 'I6').value, 2000);
      assert.equal(getCellByCoord(getSheet(monthlyBook, 'Properties'), 'J6').value, 5850.75);
      const monthlySheet = getSheet(monthlyBook, 'Collection trend');
      for (const [address, value] of Object.entries({ A4: 3850.75, D4: 9350.75, B11: 3000.25, C11: 500.5, F12: 9350.75 })) {
        assert.equal(getCellByCoord(monthlySheet, address).value, value, 'Monthly report ' + address);
      }
      assert(getCellByCoord(monthlySheet, 'A2').value.includes('to date'));
      assert.equal(monthlySheet.autoFilter.ref, 'A5:F11');
      assert.equal(monthlySheet.views[0].pane.ySplit, 5);
      const chartSpace = monthlySheet.drawing.items[0].content.chart.space;
      assert.equal(chartSpace.legend.position, 'b');
      assert.equal(chartSpace.legend.overlay, false, 'Excel reserves a separate row for the legend below the month labels');
      const chart = chartSpace.plotArea.chart;
      assert.equal(chart.grouping, 'clustered');
      assert.equal(chart.series[1].val.ref, "'Collection trend'!$C$6:$C$11");
      assert.deepEqual(chart.series.map(series => series.val.cache.at(-1)), [3000.25, 500.5, 100, 250]);
      console.log(width + ': Monthly Excel opens on the trend chart with formatted overview and property sheets.');
    }
    emptyPayments = true;
    await driver.navigate(base + '/dashboard'); await driver.ready('app-owner-collection-trend .chart-empty');
    assert(await driver.evaluate('document.querySelectorAll(".bar.is-zero").length === 6'), 'An empty period displays six zero baselines');
    await driver.evaluate('document.querySelector("app-owner-collection-trend").scrollIntoView({block:"center"})');
    fs.writeFileSync(path.join(output, 'empty-chart.png'), Buffer.from((await driver.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    assert.deepEqual(driver.errors, []);
  } finally {
    if (driver) await driver.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
