import {expect, test, type BrowserContext, type Page} from '@playwright/test'
import {API, NOW, payload} from './fixtures'
import {newWorkerTakesOver, openControlled} from './worker'

test.use({
    serviceWorkers: 'allow',
    channel: 'chromium',
    launchOptions: {ignoreDefaultArgs: ['--disable-back-forward-cache']},
})

test.skip(({browserName}) => browserName !== 'chromium')

test.beforeEach(async ({context, page}) => {
    await context.route(API, (route) => route.fulfill({json: payload()}))
    await page.clock.setFixedTime(NOW)
})

const usdOf = (page: Page) => page.locator('.amount-card[data-code="USD"] input')

async function leaveAndReturn(page: Page, context: BrowserContext, baseURL: string, back: 'goBack' | 'history' = 'goBack') {
    const elsewhere = new URL('/story-game/', baseURL).href
    await context.route(elsewhere, (route) => route.fulfill({contentType: 'text/html', body: '<title>Another app</title>'}))
    await page.evaluate(() => {
        localStorage.setItem('probe', '')
        const note = (text: string) => localStorage.setItem('probe', `${localStorage.getItem('probe')} ${text}`)
        for (const type of ['pagehide', 'pageshow', 'blur', 'focus'])
            window.addEventListener(type, () => note(type), true)
        for (const type of ['visibilitychange', 'freeze', 'resume', 'focusout', 'keydown', 'keyup', 'mousemove', 'mouseout', 'compositionend', 'beforeinput'])
            document.addEventListener(type, () => note(type === 'visibilitychange' ? `${type}:${document.visibilityState}` : type), true)
    })
    const devtools = await context.newCDPSession(page)
    await devtools.send('Page.enable')
    const reasons: string[] = []
    devtools.on('Page.backForwardCacheNotUsed', ({notRestoredExplanations}) => reasons.push(...notRestoredExplanations.map(({reason}) => reason)))

    await page.goto(elsewhere)
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1000)))
    const url = page.url() === elsewhere ? 'left' : 'TAKEN BACK'
    if (back === 'goBack') await page.goBack({waitUntil: 'commit'})
    else await page.evaluate(() => history.back())
    await expect(page.getByRole('status')).toHaveText('Rates 25 Sep, 00:00 · checked 12:00')
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)))
    const restored = await page.locator('body[data-old-bundle]').count()
    const events = await page.evaluate(() => localStorage.getItem('probe'))
    return `${url}; ${restored ? 'RESTORED' : `evicted ${reasons.join(',')}`}; events:${events}`
}

const variants: Record<string, (page: Page) => Promise<void>> = {
    '1 untouched page': async () => {},
    '2 click only': async (page) => {
        await usdOf(page).click()
    },
    '3 keyboard focus and typing, no mouse': async (page) => {
        await usdOf(page).focus()
        await page.keyboard.type('1500')
    },
    '4 click and typing': async (page) => {
        await usdOf(page).click()
        await page.keyboard.type('1500')
    },
    '5 click, typing, new worker': async (page) => {
        await usdOf(page).click()
        await page.keyboard.type('1500')
        await newWorkerTakesOver(page)
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
    },
    '6 as 5, field blurred before leaving': async (page) => {
        await usdOf(page).click()
        await page.keyboard.type('1500')
        await newWorkerTakesOver(page)
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
        await usdOf(page).blur()
    },
    '7 as 5, mouse moved off the field before leaving': async (page) => {
        await usdOf(page).click()
        await page.keyboard.type('1500')
        await newWorkerTakesOver(page)
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
        await page.mouse.move(2, 2)
    },
    '8 new worker on an untouched-by-mouse page, typing by keyboard': async (page) => {
        await usdOf(page).focus()
        await page.keyboard.type('1500')
        await newWorkerTakesOver(page)
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)))
    },
}

for (const [name, prepare] of Object.entries(variants))
    test(`probe ${name}`, async ({page, context, baseURL}) => {
        await openControlled(page)
        await prepare(page)
        expect(await leaveAndReturn(page, context, baseURL!)).toBe('PROBE')
    })

test('probe 9 as 5, back through history.back()', async ({page, context, baseURL}) => {
    await openControlled(page)
    await variants['5 click, typing, new worker'](page)
    expect(await leaveAndReturn(page, context, baseURL!, 'history')).toBe('PROBE')
})
