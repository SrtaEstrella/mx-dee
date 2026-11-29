import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { useAtBottom, useJumpToBottom } from '../messages/scrollContext.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { IconSearchOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { openSessionSearch } from '../sider/sessionSearchState.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 离开底部时在输入框上方显示的回到底部按钮 */
const JumpToBottom = () => {
  const t = useTranslate()
  const atBottom = useAtBottom()
  const jumpToBottom = useJumpToBottom()
  if (atBottom) {
    return null
  }
  return (
    <button
      type="button"
      className={styles.jumpBottom}
      aria-label={t('jumpToBottom')}
      onClick={jumpToBottom}
    >
      <IconChevronDownOutline14 />
    </button>
  )
}

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = session.title || t('untitledChat')
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader title={title} />
      ) : (
        <div className={styles.header}>
          <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
            {title}
          </div>
          <div className={clsx(styles.actions, siderCollapsed && styles.withCollapsedSider)}>
            <IconButton
              size="m"
              icon={<IconSearchOutline16 />}
              tooltip={t('conversationSearchButton')}
              tooltipPlacement="bottom"
              onClick={() => openSessionSearch(session.id)}
            />
          </div>
        </div>
      )}
      <MessageList
        session={session}
        streaming={streaming}
        siderCollapsed={siderCollapsed}
        footer={
          <div className={styles.inputContainer}>
            <JumpToBottom />
            <ChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}
