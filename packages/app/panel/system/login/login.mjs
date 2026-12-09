const form = document.querySelector('form')
const input = form.elements.token
const error = document.querySelector('[role=alert]')

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  let token = input.value.trim()
  if (/^https?:/i.test(token)) {
    try {
      token = new URL(token).searchParams.get('token') || ''
    } catch {
      token = ''
    }
  }
  try {
    if (!token) throw Error('请粘贴含 token 的启动链接或令牌。')
    const response = await fetch('/?' + new URLSearchParams({ token }), {
      credentials: 'same-origin',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) {
      throw Error(
        response.status === 401
          ? '登录凭据无效，请使用本次 DSH 启动链接。'
          : 'DSH 登录失败，请稍后重试。',
      )
    }
    input.value = ''
    location.replace('/?aurabotTab=overview')
  } catch (failure) {
    error.textContent = failure.message
    error.hidden = false
  }
})
