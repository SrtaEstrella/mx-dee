import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { applyLayoutSettings, useSettings } from '../services/settings.js'
import { ensureGlobalChoice, resolveChoice } from '../services/modelChoice.js'
import { fetchProviders, loadProviders } from '../services/providers.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { ProviderOnboarding } from '../components/settings/ProviderOnboarding.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { SessionSearch } from '../components/sider/SessionSearch.js'
import { openSessionSearch, useSessionSearch } from '../components/sider/sessionSearchState.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const searchOpen = useSessionSearch((state) => state.open)
const searchScope = useSessionSearch((state) => state.scope)
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)

  usePreventPageScroll(isMobile)

  // 应用模式下窗口控件压在页面右上角：把控件宽度写进 CSS 变量，只给那一角让位
  useEffect(() => {
    const overlay = (navigator as Navigator & {
      windowControlsOverlay?: {
        visible: boolean
        getTitlebarAreaRect?: () => DOMRect
        addEventListener?: (type: string, listener: () => void) => void
        removeEventListener?: (type: string, listener: () => void) => void
      }
    }).windowControlsOverlay
    if (!overlay) {
      return
    }
    const root = document.documentElement.style
    const apply = () => {
      const rect = overlay.visible ? overlay.getTitlebarAreaRect?.() : undefined
      const reserved = rect ? Math.max(0, window.innerWidth - Math.round(rect.x + rect.width)) : 0
      root.setProperty('--wco-controls-width', `${reserved}px`)
    }
    apply()
    overlay.addEventListener?.('geometrychange', apply)
    window.addEventListener('resize', apply)
    return () => {
      overlay.removeEventListener?.('geometrychange', apply)
      window.removeEventListener('resize', apply)
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 宽度与字号是用户偏好，启动时套用一次
  useEffect(() => applyLayoutSettings(), [])

  // 首次使用时落一个显式服务商，之后每个请求都带 provider，不再依赖网关隐式路由
  useEffect(() => {
    // 预热服务商列表：发送时需要同步判断通道类型（决定附件是否按文本注入）
    void loadProviders().catch(() => {})
    if (resolveChoice(null)) {
      return
    }
    void fetchProviders()
      .then((list) => ensureGlobalChoice(list))
      .catch(() => {})
  }, [])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    void initChat()
  }, [])

  // Ctrl/⌘ + K 唤起会话搜索；放在应用层，侧栏收起时同样有效
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openSessionSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
          {/* 没有任何可用 API 时先引导添加，避免发了消息才看到密钥错误 */}
          <ProviderOnboarding />
        </main>
        <SearchPanel />
      </div>
      {/* 会话搜索在侧栏展开与收起两种形态下都要可用，因此挂在应用层 */}
      <SessionSearch open={searchOpen} scope={searchScope} />
      <SettingsDialog />
      <Toast />
    </>
  )
}
