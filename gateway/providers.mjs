/**
 * 服务商适配层：把各上游在接口地址、鉴权、模型元数据、请求兼容处理上的差异
 * 收拢到官方与 OCGO 两个适配器里。调度层只调用适配器，不直接判断 platform。
 */

const joinUrl = (base, path) => base.replace(/\/+$/, '') + path

const modelIdOf = (raw) => (typeof raw === 'string' ? raw : raw?.id || raw?.name)

/** 统一上游的输入模态写法：官方是 "image"，OCGO 是 "image/png" 等 MIME */
const normalizeInputModalities = (inputs) => {
  if (!Array.isArray(inputs)) {
    return []
  }
  const result = new Set()
  for (const input of inputs) {
    const value = String(input).toLowerCase()
    if (value === 'image' || value.startsWith('image/')) {
      result.add('image')
    } else if (value === 'text' || value.startsWith('text/')) {
      result.add('text')
    } else if (value) {
      result.add(value)
    }
  }
  return [...result]
}

/** 不支持 latest_reminder 角色的通道：把各条 reminder 并入 system，保留日期与地点 */
const foldRemindersIntoSystem = (target) => {
  if (!Array.isArray(target.messages)) {
    return
  }
  const reminders = target.messages
    .filter((m) => m?.role === 'latest_reminder' && typeof m.content === 'string' && m.content)
    .map((m) => m.content)
  target.messages = target.messages.filter((m) => m?.role !== 'latest_reminder')
  if (reminders.length > 0) {
    const note = `当前时间与位置：${reminders.join(' | ')}`
    target.system =
      typeof target.system === 'string' && target.system
        ? `${target.system}\n\n${note}`
        : note
  }
}

export const DEFAULT_OCGO_SESSION =
  process.env.OCGO_SESSION || '63acfced-83c5-4f27-8be0-edf88cb8679e'

/** 运行时由网关按本地 .env 覆盖的默认地址与适配器会话 */
const runtime = {
  baseURLs: {},
  sessions: {},
}

export const configureProviderAdapters = ({ baseURLs = {}, sessions = {} } = {}) => {
  for (const [key, value] of Object.entries(baseURLs)) {
    if (value) runtime.baseURLs[key] = value
  }
  for (const [key, value] of Object.entries(sessions)) {
    if (value) runtime.sessions[key] = value
  }
}

const ocgoSession = (provider) =>
  provider.session || runtime.sessions.ocgo || DEFAULT_OCGO_SESSION

/**
 * 适配器字段：
 * - url/urlFor：messages、files 等接口路径
 * - modelsUrl/modelsHeaders：拉模型列表时的地址与请求头
 * - headers：JSON 请求的鉴权与版本头
 * - toolsUrl/toolsHeaders：搜索、抓页、OCR 等工具接口的地址与鉴权
 * - normalizeModel：把上游模型对象归一成 { id, inputModalities }
 * - normalizeUsage：把上游的 token 用量字段归一成 input/cacheRead/cacheCreation/output
 * - transformRequest：协议兼容处理（OCGO 剥除不认识的字段、把 reminder 并入 system）
 * - applyModelCompatibility：模型级兼容策略（官方 v4-pro 的工具/标题处理）
 * - extraConfig：创建服务商时附加的平台配置（如 OCGO 的 session）
 * - serverTools / toolsMode / rewritesAttachments / syntheticTitle：调度能力标记
 */
const officialAdapter = {
  key: 'official',
  route: 'official',
  label: 'DeepSeek API',
  apiKeyPlaceholder: 'sk-...',
  envBaseURL: 'OFFICIAL_API_BASE',
  get defaultBaseURL() {
    return runtime.baseURLs.official || 'https://api.deepseek.com'
  },
  defaultModels: ['deepseek-flash', 'deepseek-v4-pro'],
  defaultModel: 'deepseek-flash',
  bootstrap({ pickEnv }) {
    const key = pickEnv('DEEPSEEK_API_KEY', 'OFFICIAL_API_KEY')
    if (!key) return null
    return {
      id: 'official-default',
      name: this.label,
      platform: this.key,
      baseURL: this.defaultBaseURL,
      apiKey: key,
      models: [...this.defaultModels],
      defaultModel: this.defaultModel,
      toolsChannel: true,
    }
  },
  /** 官方通道自带服务端工具，可作为工具通道；工具由上游直接执行 */
  serverTools: true,
  toolsMode: 'native',
  rewritesAttachments: false,
  syntheticTitle: false,
  titleFallbackModel: 'deepseek-flash',
  modelsUrl(provider) {
    return joinUrl(provider.baseURL, '/models')
  },
  modelsHeaders(provider, key) {
    return { authorization: `Bearer ${key}` }
  },
  url(provider, path) {
    return joinUrl(provider.baseURL, `/anthropic/v1${path}`)
  },
  /** 官方工具 API（搜索、抓页、OCR）的地址与鉴权 */
  toolsUrl(provider, tool) {
    return joinUrl(provider.baseURL, `/v1/tools/${tool}`)
  },
  toolsHeaders(provider, key) {
    return { authorization: `Bearer ${key}` }
  },
  headers(provider, key) {
    return {
      'content-type': 'application/json',
      'x-api-key': key,
      authorization: `Bearer ${key}`,
      'anthropic-version': '2023-06-01',
    }
  },
  normalizeModel(raw) {
    return {
      id: modelIdOf(raw),
      inputModalities: normalizeInputModalities(raw?.input_modalities),
    }
  },
  normalizeUsage(value) {
    return {
      input: value?.input_tokens || 0,
      cacheRead: value?.cache_read_input_tokens || 0,
      cacheCreation: value?.cache_creation_input_tokens || 0,
      output: value?.output_tokens || 0,
    }
  },
  transformRequest() {},
  applyModelCompatibility({ upstreamBody, forcedReasons, wantsTitle }) {
    let titleViaFlash = false
    const reasons = []
    if (upstreamBody.model === 'deepseek-v4-pro') {
      const neededTool = forcedReasons.some(
        (reason) => reason === '智能搜索' || reason === '读取链接' || reason === '附件'
      )
      if (neededTool) {
        upstreamBody.model = 'deepseek-flash'
        reasons.push('deepseek-v4-pro 不支持服务端工具，本轮改用 deepseek-flash')
      } else {
        // v4-pro 不接受 latest_reminder 角色：并入 system，保留日期与地点信息
        foldRemindersIntoSystem(upstreamBody)
        if (Array.isArray(upstreamBody.tools)) delete upstreamBody.tools
        if (upstreamBody.title) delete upstreamBody.title
        if (wantsTitle) titleViaFlash = true
        reasons.push('deepseek-v4-pro 不支持服务端工具与标题参数，已移除 tools/title')
      }
    }
    return { reasons, titleViaFlash }
  },
}

const ocgoAdapter = {
  key: 'ocgo',
  route: 'ocgo',
  label: 'OCGO',
  apiKeyPlaceholder: 'oc_sk_...',
  envBaseURL: 'OCGO_API_BASE',
  envSession: 'OCGO_SESSION',
  get defaultBaseURL() {
    return runtime.baseURLs.ocgo || 'https://opencode.ai/zen/go/v1'
  },
  defaultModels: ['deepseek-v4.1-flash', 'deepseek-v4-pro', 'mimo-v2.6-flash'],
  defaultModel: 'deepseek-v4.1-flash',
  bootstrap({ pickEnv, credentials }) {
    const key = pickEnv('OPENCODE_GO_API_KEY', 'OCGO_API_KEY') || credentials?.ocgo
    if (!key) return null
    return {
      id: 'ocgo-default',
      name: 'OpenCode Go',
      platform: this.key,
      baseURL: this.defaultBaseURL,
      apiKey: key,
      session: runtime.sessions.ocgo || DEFAULT_OCGO_SESSION,
      models: [...this.defaultModels],
      defaultModel: this.defaultModel,
    }
  },
  serverTools: false,
  toolsMode: 'gateway',
  preferredForAuto: true,
  rewritesAttachments: true,
  syntheticTitle: true,
  modelsUrl(provider) {
    return joinUrl(provider.baseURL, '/models')
  },
  modelsHeaders(provider, key) {
    return {
      authorization: `Bearer ${key}`,
      'x-opencode-session': ocgoSession(provider),
    }
  },
  url(provider, path) {
    return joinUrl(provider.baseURL, path)
  },
  headers(provider, key) {
    return {
      'content-type': 'application/json',
      'x-opencode-session': ocgoSession(provider),
      authorization: `Bearer ${key}`,
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }
  },
  normalizeModel(raw) {
    return {
      id: modelIdOf(raw),
      inputModalities: normalizeInputModalities(raw?.modalities?.input),
    }
  },
  /**
   * OCGO 的 message_start 常把标准 token 字段留空，只在 opencode.tokens 里给出明细；
   * 汇总前先按明细补齐，否则整轮用量会一直显示 0。
   */
  normalizeUsage(value) {
    const tokens = value?.opencode?.tokens
    return {
      input: value?.input_tokens || tokens?.input || 0,
      cacheRead: value?.cache_read_input_tokens || tokens?.cache_read || 0,
      cacheCreation: value?.cache_creation_input_tokens || 0,
      output: value?.output_tokens || tokens?.output || 0,
    }
  },
  transformRequest(body, target) {
    if (Array.isArray(body.tools) && body.tools.length > 0) delete target.tools
    if (body.title) delete target.title
    if (body.safety_check) delete target.safety_check
    foldRemindersIntoSystem(target)
  },
  applyModelCompatibility() {
    return { reasons: [], titleViaFlash: false }
  },
  extraConfig(input) {
    return { session: input.session || runtime.sessions.ocgo || DEFAULT_OCGO_SESSION }
  },
}

const adapters = {
  official: officialAdapter,
  ocgo: ocgoAdapter,
}

/** 按平台名取得适配器；未知平台返回 null */
export const providerAdapter = (platform) => adapters[platform] || null

/** 按 provider 对象取得适配器，兼容只传了 platform 的调用 */
export const providerAdapterFor = (providerOrPlatform) =>
  providerAdapter(
    typeof providerOrPlatform === 'string' ? providerOrPlatform : providerOrPlatform?.platform
  )

export const providerPlatforms = Object.keys(adapters)

/** 只认已记录在配置里的模型能力；字段缺失或模型不在列表里一律按纯文本处理 */
export const providerModelReadsImages = (provider, model) =>
  !!provider &&
  !!model &&
  Array.isArray(provider.visionModels) &&
  provider.visionModels.includes(model)
