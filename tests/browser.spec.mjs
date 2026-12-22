import AxeBuilder from '@axe-core/playwright';
import {test,expect} from '@playwright/test';
import {pages,baseUrl} from '../src/data.mjs';
import {imagery,heroConcepts} from '../src/imagery.mjs';
const endpoint='https://formspree.io/f/xpqlvnaa';
test.beforeEach(async({page})=>{
  await page.route(/^https:\/\/(fonts\.|images\.pexels|www\.googletagmanager|www\.google-analytics)/,route=>route.fulfill({status:200,body:'',contentType:'text/plain'}));
});
async function fillEnquiry(page){
  await page.getByLabel('Your name').fill('ElderIndex test');
  await page.getByLabel('Work email').fill('test@example.com');
  await page.getByLabel('Project details').fill('Automated test of the enquiry interface.');
}
async function allowAnalytics(page){await page.getByRole('button',{name:'Accept all',exact:true}).click();}
async function eventNames(page){return page.evaluate(()=>Array.from(window.dataLayer||[]).filter(a=>a[0]==='event').map(a=>a[1]));}
test('forms validate inline, preserve data on failure and allow a confirmed retry',async({page})=>{
  let requests=0;
  await page.route(endpoint,route=>{requests++;return route.fulfill({status:requests===1?422:200,contentType:'application/json',body:requests===1?'{"errors":[{"message":"Test failure"}]}':'{"ok":true}'});});
  await page.goto('/talk-to-us/');
  await page.getByRole('button',{name:'Send enquiry'}).click();
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(3);
  await expect(page.getByLabel('Your name')).toBeFocused();expect(requests).toBe(0);
  await fillEnquiry(page);await page.getByLabel('Existing website').fill('example.com');
  await page.getByRole('button',{name:'Send enquiry'}).click();await expect(page.getByLabel('Existing website')).toHaveAttribute('aria-invalid','true');expect(requests).toBe(0);
  await page.getByLabel('Existing website').fill('https://example.com');await page.getByLabel('SEO & visibility',{exact:true}).check();
  await page.getByRole('button',{name:'Send enquiry'}).click();await expect(page.getByRole('status')).toContainText('could not be confirmed');
  await expect(page.getByLabel('Your name')).toHaveValue('ElderIndex test');
  await expect(page.getByLabel('SEO & visibility',{exact:true})).toBeChecked();
  await page.getByRole('button',{name:'Send enquiry'}).click();await expect(page.getByRole('status')).toContainText('your enquiry has been received');
  expect(requests).toBe(2);await expect(page.getByLabel('Your name')).toHaveValue('');
  await expect(page.getByRole('button',{name:'Enquiry received'})).toBeDisabled();
  expect(await eventNames(page)).not.toContain('generate_lead');
});
test('confirmed POST includes multiple services, blocks duplicates and tracks a consented lead without PII',async({page})=>{
  let requests=0,payload='';
  await page.route(endpoint,async route=>{requests++;payload=route.request().postData();await new Promise(r=>setTimeout(r,300));await route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'});});
  await page.goto('/talk-to-us/');await allowAnalytics(page);await fillEnquiry(page);
  await page.getByLabel('Organisation',{exact:true}).fill('Test Care');await page.getByLabel('Existing website').fill('https://example.com');
  await page.getByLabel('New website or redesign',{exact:true}).check();await page.getByLabel('SEO & visibility',{exact:true}).check();
  await page.getByRole('button',{name:'Send enquiry'}).click();
  await page.locator('form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await expect(page.getByRole('status')).toContainText('has been received');expect(requests).toBe(1);
  for(const value of ['Test Care','https://example.com','New website or redesign','SEO & visibility'])expect(payload).toContain(value);
  expect(await eventNames(page)).toContain('generate_lead');
  const analytics=await page.evaluate(()=>JSON.stringify(window.dataLayer));
  for(const personal of ['test@example.com','Test Care','Automated test of the enquiry'])expect(analytics).not.toContain(personal);
});
test('an unconfirmed 2xx response is not reported as a success',async({page})=>{
  await page.route(endpoint,route=>route.fulfill({status:200,contentType:'text/html',body:'Unexpected login page'}));
  await page.goto('/talk-to-us/');await fillEnquiry(page);await page.getByRole('button',{name:'Send enquiry'}).click();
  await expect(page.getByRole('status')).toContainText('could not be confirmed');await expect(page.getByLabel('Your name')).toHaveValue('ElderIndex test');
});
test('network failure preserves enquiry and exposes an actionable error',async({page})=>{
  await page.route(endpoint,route=>route.abort('failed'));await page.goto('/talk-to-us/');await fillEnquiry(page);
  await page.getByRole('button',{name:'Send enquiry'}).click();await expect(page.getByRole('status')).toContainText('email hello@elderindex.co.uk');
  await expect(page.getByRole('button',{name:'Send enquiry'})).toBeEnabled();await expect(page.getByLabel('Project details')).not.toHaveValue('');
});
test('a timed-out submission keeps the message and never records a lead',async({page})=>{
  await page.clock.install();
  await page.route(endpoint,()=>{});
  await page.goto('/talk-to-us/');await allowAnalytics(page);await fillEnquiry(page);
  await page.getByRole('button',{name:'Send enquiry'}).click();
  await expect(page.getByRole('status')).toContainText('Sending your enquiry');
  await page.clock.fastForward(21000);
  await expect(page.getByRole('status')).toContainText('couldn’t confirm your enquiry in time');
  await expect(page.getByLabel('Project details')).not.toHaveValue('');
  expect(await eventNames(page)).not.toContain('generate_lead');
});
test('analytics waits for consent, persists rejection, records contact clicks separately and can be revoked',async({page})=>{
  let analyticsRequests=0;page.on('request',r=>{if(r.url().includes('googletagmanager.com'))analyticsRequests++;});
  await page.goto('/talk-to-us/?email=must-not-track@example.com');expect(analyticsRequests).toBe(0);
  await page.getByRole('button',{name:'Reject optional',exact:true}).click();await page.reload();
  await expect(page.locator('.consent-banner')).toBeHidden();expect(analyticsRequests).toBe(0);
  await page.getByRole('button',{name:'Cookie preferences'}).click();await allowAnalytics(page);
  await expect.poll(()=>analyticsRequests).toBe(1);
  await page.evaluate(()=>{document.addEventListener('click',e=>{if(e.target.closest('a[href^="mailto:"],a[href^="tel:"]'))e.preventDefault()});document.querySelector('a[href^="mailto:"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));const phone=document.createElement('a');phone.href='tel:000000000';document.body.append(phone);phone.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));phone.remove();});
  expect(await eventNames(page)).toEqual(expect.arrayContaining(['email_click','phone_click']));
  expect(await page.evaluate(()=>JSON.stringify(window.dataLayer))).not.toContain('must-not-track');
  await page.evaluate(()=>{document.cookie='_ga=testing; path=/';});
  await page.getByRole('button',{name:'Cookie preferences'}).click();
  await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Reject optional',exact:true}).click()]);
  expect(await page.evaluate(()=>window['ga-disable-G-TEST123'])).toBe(true);expect(await page.evaluate(()=>document.cookie)).not.toContain('_ga=');
});
test('homepage is compact, contact qualifies, guides use contextual next steps and genuine author metadata',async({page})=>{
  await page.goto('/');await expect(page.locator('form input:not([type="checkbox"]), form textarea')).toHaveCount(4);await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.goto('/talk-to-us/');await expect(page.getByRole('checkbox')).toHaveCount(5);
  await page.goto('/guides/care-directory-comparison/');await expect(page.locator('table tbody tr')).toHaveCount(5);await expect(page.locator('form')).toHaveCount(0);await expect(page.locator('.article-byline')).toContainText('Josh');await expect(page.locator('.guide-next-step a').first()).toHaveAttribute('href','/services/care-directory-management/');
  await expect(page.getByRole('link',{name:'Google Business Profile checklist'})).toHaveCount(0);
});
test('navigation supports hover, focus, Escape and mobile taps',async({page})=>{
  await page.goto('/');const menu=page.locator('#services-submenu'),trigger=page.locator('.services-toggle');
  await trigger.hover();await expect(menu).toBeVisible();await menu.getByRole('link',{name:'Website design',exact:true}).hover();await expect(menu).toBeVisible();
  await trigger.focus();await page.keyboard.press('Escape');await expect(menu).toBeHidden();await page.keyboard.press('Enter');await expect(menu).toBeVisible();await page.keyboard.press('Tab');await expect(menu.getByRole('link',{name:'All services',exact:true})).toBeFocused();
  await page.setViewportSize({width:390,height:844});await page.locator('.menu-button').click();await page.locator('.mobile-services summary').click();await expect(page.locator('.mobile-services a').last()).toBeVisible();
});
test('Meadow House photographic hero keeps legible headline and supporting copy at desktop widths',async({page})=>{
  for(const width of [1440,1728]){
    await page.setViewportSize({width,height:1000});
    await page.goto('/concepts/the-meadow-house/');
    const metrics=await page.evaluate(()=>{
      const hero=document.querySelector('.demo-meadow > .demo-hero');
      const title=hero.querySelector('h1'),copy=hero.querySelector('.demo-hero-copy'),description=copy.querySelector('p'),button=copy.querySelector('.demo-action');
      const titleBox=title.getBoundingClientRect(),copyBox=copy.getBoundingClientRect(),textBox=description.getBoundingClientRect(),heroBox=hero.getBoundingClientRect();
      return {titleLines:titleBox.height/parseFloat(getComputedStyle(title).lineHeight),
        descriptionLines:textBox.height/parseFloat(getComputedStyle(description).lineHeight),
        titleWidth:titleBox.width,copyWidth:copyBox.width,heroHeight:heroBox.height,
        buttonBottom:button.getBoundingClientRect().bottom,heroBottom:heroBox.bottom};
    });
    expect(metrics.titleWidth,`headline too narrow at ${width}px`).toBeGreaterThan(600);
    expect(metrics.copyWidth,`copy container too narrow at ${width}px`).toBeGreaterThan(700);
    expect(metrics.titleLines,`headline wraps excessively at ${width}px`).toBeLessThan(3);
    expect(metrics.descriptionLines,`description wraps excessively at ${width}px`).toBeLessThan(4);
    expect(metrics.heroHeight,`hero extends too far down at ${width}px`).toBeLessThan(860);
    expect(metrics.buttonBottom,`hero CTA is below fold at ${width}px`).toBeLessThanOrEqual(metrics.heroBottom);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto('/concepts/the-meadow-house/');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const visibleCTA=await page.evaluate(()=>{
    const h=document.querySelector('.demo-meadow > .demo-hero').getBoundingClientRect();
    const b=document.querySelector('.demo-meadow .demo-action').getBoundingClientRect();
    return b.top>=h.top&&b.bottom<=h.bottom;
  });
  expect(visibleCTA,'mobile CTA should stay inside photographic hero').toBe(true);
});
test('crawl every page at desktop and mobile widths without JS exceptions or missing local resources',async({page})=>{
  test.setTimeout(90000); // Whole-site crawl now visits 60 page/viewport combinations.
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().startsWith('http://127.0.0.1:4185')&&r.status()>=400)errors.push(r.url()+': '+r.status());});
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:1000});
    const seenPhotos=new Set();
    for(const p of pages){
      await page.goto(p.path);await expect(page.locator('h1')).toHaveCount(1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${p.path} overflow at ${width}`).toBe(true);
      for(const input of await page.locator('form input,form textarea').all())expect(await input.evaluate(e=>Boolean(e.labels?.length)),p.path+' field label').toBe(true);
      const photos=await page.locator('img[data-photo-id],img[data-concept-id]').evaluateAll(async images=>{for(const img of images){img.loading='eager';await img.decode();if(!img.naturalWidth)throw new Error('Undecodable photograph '+img.src);}return images.map(img=>({id:img.dataset.photoId||('concept:'+img.dataset.conceptId),local:new URL(img.currentSrc).origin===location.origin,rendered:img.getBoundingClientRect().width>0&&img.getBoundingClientRect().height>0}));});
      for(const photo of photos){expect(seenPhotos.has(photo.id),'Repeated photo '+photo.id).toBe(false);seenPhotos.add(photo.id);expect(photo.local&&photo.rendered,'Local visible photo '+photo.id).toBe(true);}
      const tables=page.locator('.table-scroll');for(const table of await tables.all())expect(await table.evaluate(e=>e.clientWidth<=document.documentElement.clientWidth)).toBe(true);
    }
    expect(seenPhotos.size).toBe(Object.keys(imagery).length+Object.keys(heroConcepts).length);
  }
  expect(errors).toEqual([]);
});

test('every generated page passes automated WCAG A/AA checks on desktop and mobile',async({page})=>{
  test.setTimeout(180000);
  for(const width of [1440,390]) for(const {path} of pages){
    await page.setViewportSize({width,height:1000});
    await page.goto(path);await page.evaluate(()=>document.fonts.ready);
    const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),path).toEqual([]);
  }
});

test('commercial entry pages keep a direct enquiry route',async({page})=>{
  const destinations=pages.filter(p=>p.kind==='service'||p.kind==='services').map(p=>p.path);
  for(const path of destinations){
    await page.goto(path);
    const enquiry=page.locator('.page-hero a[href="/talk-to-us/"]').first();
    await expect(enquiry,path).toBeVisible();
  }
});

test('SEO readers can compare design and management without losing the direct SEO enquiry',async({page})=>{
  for(const path of ['/services/care-home-seo/','/services/home-care/']){
    await page.goto(path);
    await expect(page.locator('.page-hero a[href="/talk-to-us/"]').first()).toBeVisible();
    await page.locator('.service-copy-block a[href="/services/website-design/"]').click();
    await expect(page).toHaveURL(/\/services\/website-design\/$/);
    await page.locator('.service-copy-block a[href="/services/website-management/"]').click();
    await expect(page).toHaveURL(/\/services\/website-management\/$/);
    await page.locator('.service-copy-block a[href="/services/website-design/"]').click();
    await page.locator('.page-hero a[href="/talk-to-us/"]').first().click();
    await expect(page.locator('form[data-enquiry-form="contact"]')).toBeVisible();
  }
});

test('guides retain SEO implementation routes and offer relevant complementary services',async({page})=>{
  await page.goto('/guides/home-care-local-seo/');
  await page.locator('.guide-block a[href="/services/home-care/"]').click();
  await expect(page).toHaveURL(/\/services\/home-care\/$/);
  await page.goto('/guides/home-care-local-seo/');
  await page.locator('.guide-block a[href="/services/website-management/"]').click();
  await expect(page).toHaveURL(/\/services\/website-management\/$/);
  await page.locator('.page-hero a[href="/talk-to-us/"]').first().click();
  await expect(page.locator('form[data-enquiry-form="contact"]')).toBeVisible();
  await page.goto('/guides/care-directory-comparison/');
  await expect(page.locator('.guide-block a[href="/services/care-directory-management/"]')).toHaveCount(1);
  await page.locator('.guide-block a[href="/services/website-design/"]').click();
  await expect(page).toHaveURL(/\/services\/website-design\/$/);
});

test('design buyers can compare optional upkeep and SEO and use the briefing guide on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/services/website-design/');
  const afterLaunch=page.locator('.service-copy-block').filter({has:page.getByRole('heading',{name:'What happens after launch?',exact:true})});
  await expect(afterLaunch).toContainText('Neither ongoing service is a compulsory add-on');
  await afterLaunch.getByRole('link',{name:'website management',exact:true}).click();
  await expect(page).toHaveTitle('Website Management for Care Homes & Agencies | ElderIndex');
  await expect(page.getByRole('heading',{name:'Maintenance and SEO have different scopes'})).toBeVisible();
  await page.locator('.service-copy-block a[href="/services/search-visibility/"]').click();
  await expect(page.locator('.page-hero a[href="/talk-to-us/"]').first()).toBeVisible();
  await page.goto('/guides/choosing-a-care-website/');
  await page.locator('.article-contents a').filter({hasText:'What should we prepare before briefing a designer?'}).click();
  await expect(page.locator(':target')).toContainText('names, biographies and images');
  await page.locator('.guide-block a[href="/services/website-design/"]').click();
  await expect(page.locator('.page-hero a[href="/talk-to-us/"]').first()).toBeVisible();
});

test('rendered schema identifies visible page subjects and images without inventing proof',async({page})=>{
  for(const p of pages){
    await page.goto(p.path);
    const graph=await page.locator('script[type="application/ld+json"]').evaluate(el=>JSON.parse(el.textContent)['@graph']);
    const webpage=graph.find(n=>n['@type']==='WebPage');
    const ids=graph.map(n=>n['@id']);
    expect(new Set(ids).size,p.path).toBe(ids.length);
    if(p.kind==='service'||p.kind==='guide'){
      const entity=graph.find(n=>n['@type']===(p.kind==='service'?'Service':'Article'));
      expect(webpage.mainEntity['@id']).toBe(entity['@id']);
      expect(entity.mainEntityOfPage['@id']).toBe(webpage['@id']);
      if(p.kind==='service')expect(entity.serviceType).not.toContain('|');
      else {
        expect(entity.author['@id']).toBe(baseUrl+'/about/#founder');
        expect(entity.image).toBeUndefined();
      }
    }
    if(webpage.primaryImageOfPage){
      const imagePath=new URL(webpage.primaryImageOfPage.url).pathname;
      await expect(page.locator(`main img[src="${imagePath}"]`)).toHaveCount(1);
      expect(webpage.primaryImageOfPage.width).toBeGreaterThan(0);
    }
    expect(graph.some(n=>['Review','AggregateRating'].includes(n['@type']))).toBe(false);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex, follow');
  }
});

test('expanded design, management and buying guide pass automated accessibility checks',async({page})=>{
  for(const path of ['/services/website-design/','/services/website-management/','/guides/choosing-a-care-website/']){
    await page.goto(path);await page.evaluate(()=>document.fonts.ready);
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),path).toEqual([]);
  }
});

test('digital glossary fragments and methodology keep useful routes to commercial services',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/guides/');
  await page.getByRole('link',{name:'care SEO glossary',exact:true}).click();
  await expect(page).toHaveURL(/\/glossary\/$/);
  for(const id of ['hosting','crawlability','url-structure','responsive-design']){
    await page.locator(`.article-contents a[href="#${id}"]`).click();
    await expect(page.locator(':target')).toHaveAttribute('id',id);
  }
  await page.goto('/framework/');
  await page.locator('.article-contents a[href="#relevance"]').click();
  await page.locator('#relevance a[href="/services/home-care/"]').click();
  await expect(page.locator('.page-hero a[href="/talk-to-us/"]').first()).toBeVisible();
});

test('cookie settings are granular, keyboard accessible and closing does not grant consent',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Manage preferences',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('switch',{name:'Analytics',exact:true})).not.toBeChecked();
  await expect(page.getByRole('switch',{name:'Advertising & social media'})).toBeDisabled();
  const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(results.violations.map(v=>v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await eventNames(page)).toEqual([]);
  await expect(page.getByRole('button',{name:'Manage preferences',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Manage preferences',exact:true}).click();
  await page.getByRole('switch',{name:'Analytics',exact:true}).check();
  await page.getByRole('button',{name:'Save preferences'}).click();
  expect(await eventNames(page)).toContain('page_view');
  await page.reload();await expect(page.locator('.consent-banner')).toBeHidden();
  await page.getByRole('button',{name:'Cookie preferences',exact:true}).click();
  await expect(page.getByRole('switch',{name:'Analytics',exact:true})).toBeChecked();
  await page.getByRole('switch',{name:'Analytics',exact:true}).uncheck();
  await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Save preferences'}).click()]);
  await expect(page.locator('.consent-banner')).toBeHidden();
  expect(await eventNames(page)).toEqual([]);
});

test('expired, malformed and differently scoped preferences never enable analytics',async({page})=>{
  for(const saved of [
    '{broken',
    JSON.stringify({scope:'2026-10-28:ga4=G-TEST123:preferences=off:marketing=off',at:Date.now()-181*86400000,analytics:true,preferences:false,marketing:false}),
    JSON.stringify({scope:'2026-10-28:ga4=off:preferences=off:marketing=off',at:Date.now(),analytics:true,preferences:false,marketing:false})
  ]){
    await page.goto('/');await page.evaluate(value=>localStorage.setItem('elderindex-cookie-consent-v2',value),saved);await page.reload();
    await expect(page.locator('.consent-banner')).toBeVisible();expect(await eventNames(page)).toEqual([]);
  }
});

test('privacy controls fail closed when browser storage is unavailable',async({page})=>{
  await page.addInitScript(()=>{Storage.prototype.getItem=()=>{throw Error('blocked')};Storage.prototype.setItem=()=>{throw Error('blocked')};});
  await page.goto('/talk-to-us/');
  await page.getByRole('button',{name:'Reject optional',exact:true}).click();
  await expect(page.locator('.consent-banner')).toBeHidden();expect(await eventNames(page)).toEqual([]);
  await page.reload();await expect(page.locator('.consent-banner')).toBeVisible();
});

test('legal pages contain the approved business policy and keep the home address out of commercial pages',async({page})=>{
  await page.goto('/terms/');
  await expect(page.locator('main')).toContainText('Joshua Fraser Shaw');
  await expect(page.locator('main')).toContainText('not VAT registered');
  await expect(page.locator('main')).toContainText('does not entitle you to a pro-rata refund');
  await expect(page.locator('main')).toContainText('if we breach the agreement');
  await expect(page.locator('main')).not.toContainText('Draft pending');
  await page.goto('/privacy/');await expect(page.locator('main')).toContainText('at least annually');
  await expect(page.locator('main')).toContainText('Gmail');
  await page.goto('/');await expect(page.locator('body')).not.toContainText('Connynger');
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText('That page isn’t here.');
  await expect(page.locator('main a[href="/"]')).toBeVisible();
  await expect(page.locator('main a[href="/services/"]')).toBeVisible();
});

test('the real analytics-off build offers controls without loading any tracker',async({page})=>{
  const {render}=await import('../src/template.mjs');
  // Runner uses the real default config; the main browser server uses a fake GA
  // ID for consent tests. Serve an actual default-rendered page for this case.
  await page.route('http://127.0.0.1:4185/no-tracking-test',route=>route.fulfill({contentType:'text/html',body:render(pages[0])}));
  const external=[];page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:4185'))external.push(r.url());});
  await page.goto('/no-tracking-test');
  await expect(page.locator('.consent-banner')).toContainText('no analytics or advertising trackers');
  expect(await page.evaluate(()=>localStorage.length)).toBe(0);
  await page.getByRole('button',{name:'Accept all',exact:true}).click();
  await page.getByRole('button',{name:'Cookie preferences',exact:true}).click();
  await expect(page.getByRole('switch',{name:'Analytics',exact:true})).toBeDisabled();
  expect(await eventNames(page)).toEqual([]);expect(external).toEqual([]);
});

test('Provider links lead to specialist services and enquiry routes', async ({page})=>{
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:900});
    for(const [label,slug,cta] of [
      ['Care home SEO','care-home-seo','Discuss your care home’s visibility'],
      ['Home care SEO','home-care','Discuss your agency’s local SEO'],
      ['','care-directory-management','Discuss your directory profiles']
    ]){
      if(label){
        await page.goto('/');
        const card=page.locator('.service-tile').filter({hasText:'Search visibility'});
        await expect(card.locator('a[href="/services/search-visibility/"]')).toBeVisible();
        await card.getByRole('link',{name:label,exact:true}).click();
        await expect(page).toHaveURL('/services/'+slug+'/');
        await page.goto('/services/search-visibility/');
        await page.locator('.page-hero').getByRole('link',{name:label,exact:true}).click();
      }else{
        await page.goto('/services/care-directory-management/');
        await expect(page.locator('.service-copy-block a[href="/services/search-visibility/"]')).toHaveText('local SEO');
      }
      await expect(page).toHaveURL('/services/'+slug+'/');
      await expect(page.locator('#contact input[name="website"]')).toHaveJSProperty('required',false);
      const action=page.locator('.hero-buttons').getByRole('link',{name:cta,exact:true});
      await expect(action).toBeVisible();
      expect(await action.evaluate(a=>a.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
      await action.click();
      await expect(page).toHaveURL('/talk-to-us/');
    }
    await page.goto('/services/website-design/');
    const caption=page.locator('.service-device-figure figcaption');
    await expect(caption).toContainText('Illustrative, uncommissioned');
    for(const slug of ['the-meadow-house','kindred-at-home']){
      await expect(caption.locator('a[href="/concepts/'+slug+'/"]')).toBeVisible();
    }
  }
});
