import { createContext, useContext } from 'react'

/** 渲染更新后请求滚到底部；用户上滑离开底部时由列表忽略 */
export const ScrollToBottomContext = createContext<() => void>(() => {})

export const useScrollToBottom = () => useContext(ScrollToBottomContext)

/** 消息列表当前是否停在底部附近；用于决定是否显示「回到底部」按钮 */
export const AtBottomContext = createContext(true)

export const useAtBottom = () => useContext(AtBottomContext)

/** 用户主动回到底部：无视「跟随」状态，直接滚到末尾 */
export const JumpToBottomContext = createContext<() => void>(() => {})

export const useJumpToBottom = () => useContext(JumpToBottomContext)
