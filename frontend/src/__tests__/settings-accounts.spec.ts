import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { http, HttpResponse } from 'msw'
import AccountsSection from '@/components/settings/AccountsSection.vue'
import { useAuthStore } from '@/stores/auth'
import { toastMessage } from '@/lib/toast'
import { server } from '@/mocks/node'

// 罐頭 GET accounts（handlers 預設）：acc-1 現金 is_default、acc-2 台新 bank。
async function mountSection(): Promise<VueWrapper> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().access = 'token'
  const wrapper = mount(AccountsSection, { global: { plugins: [pinia] } })
  await flushPromises() // ensure() 載入 reference 三清單
  return wrapper
}

beforeEach(() => {
  localStorage.clear()
  toastMessage.value = ''
})

describe('AccountsSection — 列表', () => {
  it('渲染每帳戶的類型標籤、格式化餘額、預設徽章（恰一個）', async () => {
    const wrapper = await mountSection()
    expect(wrapper.findAll('[data-test="account-row"]')).toHaveLength(2)
    expect(wrapper.text()).toContain('現金')
    expect(wrapper.text()).toContain('銀行')
    expect(wrapper.text()).toContain('12,350') // 餘額千分位（唯讀顯示；全零小數部省略）
    expect(wrapper.findAll('[data-test="account-default-badge"]')).toHaveLength(1)
  })
})

describe('AccountsSection — 新增', () => {
  it('填表送出 POST（剝唯讀欄）→ 成功 toast', async () => {
    let body: Record<string, unknown> | null = null
    server.use(
      http.post('*/api/ledger/accounts/', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...body, id: 'new-1', balance: '0.00' }, { status: 201 })
      }),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-name"]').setValue('信用卡A')
    await wrapper.find('[data-test="account-type"]').setValue('credit_card')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(body).toMatchObject({ name: '信用卡A', type: 'credit_card', is_default: false })
    expect(body).not.toHaveProperty('id') // 唯讀衍生欄未送
    expect(body).not.toHaveProperty('balance')
    expect(toastMessage.value).toContain('已儲存')
  })

  it('重名 400 逐欄如實顯示、dialog 不關', async () => {
    server.use(
      http.post('*/api/ledger/accounts/', () =>
        HttpResponse.json({ name: ['此名稱已使用'] }, { status: 400 }),
      ),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-name"]').setValue('現金')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-test="account-error"]').text()).toContain('此名稱已使用')
  })
})

describe('AccountsSection — 初始金額', () => {
  it('填了初始金額 → POST 帶 initial_balance', async () => {
    let body: Record<string, unknown> | null = null
    server.use(
      http.post('*/api/ledger/accounts/', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...body, id: 'new-1', balance: '50000.00' }, { status: 201 })
      }),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-name"]').setValue('台新')
    await wrapper.find('[data-test="account-initial-balance"]').setValue('50000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(body).toMatchObject({ name: '台新', initial_balance: '50000' })
    expect(toastMessage.value).toContain('已儲存')
  })

  it('負數＋一位小數照送（信用卡欠款）', async () => {
    let body: Record<string, unknown> | null = null
    server.use(
      http.post('*/api/ledger/accounts/', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...body, id: 'new-1', balance: '-5000.50' }, { status: 201 })
      }),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-name"]').setValue('信用卡A')
    await wrapper.find('[data-test="account-initial-balance"]').setValue('-5000.5')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(body).toMatchObject({ initial_balance: '-5000.5' })
  })

  it('新增視窗有此欄；留空送出不帶 initial_balance（後端對空字串回 400）', async () => {
    let body: Record<string, unknown> | null = null
    server.use(
      http.post('*/api/ledger/accounts/', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...body, id: 'new-1', balance: '0.00' }, { status: 201 })
      }),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    expect(wrapper.find('[data-test="account-initial-balance"]').exists()).toBe(true)
    await wrapper.find('[data-test="account-name"]').setValue('台新')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(body).toMatchObject({ name: '台新' })
    expect(body).not.toHaveProperty('initial_balance')
  })

  it.each(['1.234', 'abc'])('初始金額 %s 格式錯 → 顯示錯誤、不發請求', async (bad) => {
    let posted = false
    server.use(
      http.post('*/api/ledger/accounts/', () => {
        posted = true
        return HttpResponse.json({}, { status: 201 })
      }),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-name"]').setValue('台新')
    await wrapper.find('[data-test="account-initial-balance"]').setValue(bad)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(posted).toBe(false)
    expect(wrapper.find('[data-test="account-error"]').text()).toContain('初始金額')
  })

  it('編輯視窗沒有此欄，先前取消的新增留下的值也不會隨 PATCH 送出', async () => {
    let body: Record<string, unknown> | null = null
    server.use(
      http.patch('*/api/ledger/accounts/:id', async ({ request, params }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ id: params.id, ...body })
      }),
    )
    const wrapper = await mountSection()
    // 新增視窗打了初始金額後取消：新增與編輯共用同一份 form，這個值還留在裡面
    await wrapper.find('[data-test="account-new"]').trigger('click')
    await wrapper.find('[data-test="account-initial-balance"]').setValue('999')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '取消')!
      .trigger('click')
    await wrapper.findAll('[data-test="account-edit"]')[0]!.trigger('click')

    expect(wrapper.find('[data-test="account-initial-balance"]').exists()).toBe(false)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(body).toMatchObject({ name: '現金' })
    expect(body).not.toHaveProperty('initial_balance')
  })
})

describe('AccountsSection — is_default 切換', () => {
  it('設非預設帳戶為預設 → PATCH 本筆；重抓後恰一預設', async () => {
    let patchedId: string | readonly string[] | undefined
    let patchBody: Record<string, unknown> | null = null
    // 有狀態 handler：GET 依 defaulted 算 is_default（mount 時 acc-1 預設），PATCH 翻轉它，
    // 重抓時反映新預設 → 驗「單選語意＋重抓後恰一預設」。
    let defaulted = 'acc-1'
    server.use(
      http.patch('*/api/ledger/accounts/:id', async ({ request, params }) => {
        patchedId = params.id
        patchBody = (await request.json()) as Record<string, unknown>
        defaulted = String(params.id)
        return HttpResponse.json({ id: params.id, ...patchBody })
      }),
      http.get('*/api/ledger/accounts/', () =>
        HttpResponse.json({
          count: 2,
          next: null,
          previous: null,
          results: [
            {
              id: 'acc-1',
              name: '現金',
              type: 'cash',
              balance: '12350.00',
              is_default: defaulted === 'acc-1',
            },
            {
              id: 'acc-2',
              name: '台新銀行',
              type: 'bank',
              balance: '236000.00',
              is_default: defaulted === 'acc-2',
            },
          ],
        }),
      ),
    )
    const wrapper = await mountSection()
    await wrapper.find('[data-test="account-set-default"]').trigger('click') // acc-2（唯一非預設）
    await flushPromises()

    expect(patchedId).toBe('acc-2')
    expect(patchBody).toEqual({ is_default: true })
    expect(wrapper.findAll('[data-test="account-default-badge"]')).toHaveLength(1)
  })
})

describe('AccountsSection — 刪除', () => {
  it('有交易的帳戶 409 → 顯示後端 detail 人話', async () => {
    server.use(
      http.delete('*/api/ledger/accounts/:id', () =>
        HttpResponse.json({ detail: '帳戶尚有交易或定期定額規則，無法刪除' }, { status: 409 }),
      ),
    )
    const wrapper = await mountSection()
    await wrapper.findAll('[data-test="account-delete"]')[0]!.trigger('click')
    await wrapper.find('[data-test="account-confirm-delete"]').trigger('click')
    await flushPromises()

    expect(toastMessage.value).toContain('無法刪除')
  })

  it('空帳戶刪除 204 → 已刪除 toast', async () => {
    server.use(
      http.delete('*/api/ledger/accounts/:id', () => new HttpResponse(null, { status: 204 })),
    )
    const wrapper = await mountSection()
    await wrapper.findAll('[data-test="account-delete"]')[0]!.trigger('click')
    await wrapper.find('[data-test="account-confirm-delete"]').trigger('click')
    await flushPromises()

    expect(toastMessage.value).toContain('已刪除')
  })
})
