import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconApiOutline16,
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconSettingsOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useChatStore } from '../../services/chat/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import { loadAppSettings, saveAppSettings, useAppSettings } from '../../services/appSettings.js'
import {
  isChineseBrowser,
  setAutoCollapseThinking,
  setCustomInstructions,
  setLocale,
  setLocation,
  setMessageFontSize,
  setMessageWidth,
  setThemePreference,
  setTtsVoice,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ApiProviders } from './ApiProviders.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  return open ? <SettingsContent /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  { value: 'providers', label: 'settingDialogAsideProvidersOptionLabel', icon: <IconApiOutline16 /> },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
]

const SettingsContent = () => {
  const t = useTranslate()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  const historyImport = useHistoryImport()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            closeSettings()
          }
        }}
      >
        <div role="tablist" className={styles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
              onClick={() => setSection(item.value)}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className={styles.content}>
          {section === 'general' ? (
            <>
              <ThemeSetting />
              <LocaleSetting />
              <GatewaySetting />
              <MessageWidthSetting />
              <MessageFontSizeSetting />
              <AutoCollapseThinkingSetting />
              <CustomInstructionsSetting />
              <TtsVoiceSetting />
              <LocationSetting />
            </>
          ) : section === 'providers' ? (
            <ApiProviders />
          ) : (
            <>
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              <ExportHistory disabled={historyBusy} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
            </>
          )}
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

/** 网关端口；启动时是否打开浏览器沿用默认行为 */
const GatewaySetting = () => {
  const t = useTranslate()
  const settings = useAppSettings((state) => state.settings)
  const [restart, setRestart] = useState(false)
  useEffect(() => {
    void loadAppSettings()
  }, [])
  const save = async (port: number) => {
    if (!settings) {
      return
    }
    const required = await saveAppSettings({ ...settings, port })
    if (required === null) {
      showToast({ key: 'gatewaySettingSaveFailed', type: 'error' })
      return
    }
    setRestart(required)
  }
  return (
    <SettingCell
      label={t('settingsGatewayPort')}
      description={restart ? t('settingsGatewayRestartHint') : t('settingsGatewayPortHint')}
      status={null}
      action={
        <input
          type="number"
          className={styles.importNumber}
          min={1024}
          max={65535}
          step={1}
          value={settings?.port ?? ''}
          aria-label={t('settingsGatewayPort')}
          onChange={(event) => void save(Number(event.target.value) || 8090)}
        />
      }
    />
  )
}

/** 自定义指令：固定身份句之后追加的用户指令 */
const CustomInstructionsSetting = () => {
  const t = useTranslate()
  const value = useSettings((state) => state.customInstructions)
  return (
    <div className={styles.customInstructions}>
      <div className={styles.customInstructionsLabel}>{t('settingsCustomInstructions')}</div>
      <textarea
        className={styles.customInstructionsInput}
        value={value}
        rows={4}
        placeholder={t('settingsCustomInstructionsPlaceholder')}
        aria-label={t('settingsCustomInstructions')}
        onChange={(event) => setCustomInstructions(event.target.value)}
      />
      <div className={styles.importHint}>{t('settingsCustomInstructionsHint')}</div>
    </div>
  )
}

/** 消息区宽度：固定几档，前台只给描述 */
const WIDTH_OPTIONS = [
  { value: 680, label: 'settingsWidthNarrow' },
  { value: 0, label: 'settingsWidthStandard' },
  { value: 1000, label: 'settingsWidthWide' },
  { value: 1240, label: 'settingsWidthWidest' },
] as const

const MessageWidthSetting = () => {
  const t = useTranslate()
  const width = useSettings((state) => state.messageWidth)
  return (
    <SettingCell
      label={t('settingsMessageWidth')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsMessageWidth')}
          value={String(width)}
          options={WIDTH_OPTIONS.map((option) => ({
            value: String(option.value),
            label: t(option.label),
          }))}
          onChange={(value) => setMessageWidth(Number(value))}
        />
      }
    />
  )
}

/** 正文字号：固定几档 */
const FONT_OPTIONS = [
  { value: 13, label: 'settingsFontSmall' },
  { value: 14, label: 'settingsFontStandard' },
  { value: 16, label: 'settingsFontLarge' },
  { value: 18, label: 'settingsFontLarger' },
] as const

const MessageFontSizeSetting = () => {
  const t = useTranslate()
  const size = useSettings((state) => state.messageFontSize)
  return (
    <SettingCell
      label={t('settingsMessageFontSize')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsMessageFontSize')}
          value={String(size)}
          options={FONT_OPTIONS.map((option) => ({
            value: String(option.value),
            label: t(option.label),
          }))}
          onChange={(value) => setMessageFontSize(Number(value))}
        />
      }
    />
  )
}

const AutoCollapseThinkingSetting = () => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.autoCollapseThinking)
  return (
    <SettingCell
      label={t('settingsAutoCollapseThinking')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsAutoCollapseThinking')}
          value={enabled ? 'on' : 'off'}
          options={[
            { value: 'on', label: t('settingsToggleOn') },
            { value: 'off', label: t('settingsToggleOff') },
          ]}
          onChange={(value) => setAutoCollapseThinking(value === 'on')}
        />
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上；导入过程中留在原地显示进度 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const busy = historyImport.busy
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      // 导入中不允许关闭，避免误以为已取消
      onClose={busy ? () => {} : historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus disabled={busy} onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" disabled={busy} onClick={() => void historyImport.confirm()}>
            {busy ? t('historyImporting') : t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      {busy ? (
        <div className={styles.importProgress} role="status" aria-live="polite">
          <span>{t('historyImporting')}</span>
          {historyImport.progress?.processed ? (
            <span className={styles.importProgressCount}>
              {t('historyImportingProgress', {
                processed: historyImport.progress.processed,
                total: historyImport.progress.total,
              })}
            </span>
          ) : null}
          {historyImport.progress?.total ? (
            <span
              className={styles.importBar}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={historyImport.progress.total}
              aria-valuenow={historyImport.progress.processed}
            >
              <span
                style={{
                  width: `${(historyImport.progress.processed / historyImport.progress.total) * 100}%`,
                }}
              />
            </span>
          ) : null}
        </div>
      ) : null}
      <fieldset className={styles.importFields} disabled={busy}>
        <label className={styles.importMerge}>
          <input
            type="checkbox"
            checked={historyImport.merge}
            onChange={(event) => historyImport.setMerge(event.target.checked)}
          />
          <span>{t('historyImportMerge')}</span>
        </label>
      <label className={styles.importMerge}>
        <input
          type="checkbox"
          checked={historyImport.includeImages}
          onChange={(event) => historyImport.setIncludeImages(event.target.checked)}
        />
        <span>{t('historyImportIncludeImages')}</span>
      </label>
      <label className={styles.importOption}>
        <span>{t('historyImportMinTurns')}</span>
        <input
          type="number"
          min={0}
          max={999}
          step={1}
          className={styles.importNumber}
          value={historyImport.minTurns}
          onChange={(event) => historyImport.setMinTurns(Math.max(0, Number(event.target.value) || 0))}
        />
        <span className={styles.importHint}>{t('historyImportMinTurnsHint')}</span>
      </label>
      <label className={styles.importOption}>
        <span>{t('historyImportRecentDays')}</span>
        <input
          type="number"
          min={0}
          max={9999}
          step={1}
          className={styles.importNumber}
          value={historyImport.recentDays}
          onChange={(event) => historyImport.setRecentDays(Math.max(0, Number(event.target.value) || 0))}
        />
        <span className={styles.importHint}>{t('historyImportRecentDaysHint')}</span>
      </label>
      </fieldset>
      <div className={styles.importConfirmText}>
        {historyImport.merge
          ? t('historyImportMergeDescription')
          : t('historyImportConfirmDescription')}
      </div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后弹窗留在原地显示进度，导入结束才关闭。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [merge, setMerge] = useState(true)
  const [includeImages, setIncludeImages] = useState(true)
  const [minTurns, setMinTurns] = useState(0)
  const [recentDays, setRecentDays] = useState(0)
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setBusy(true)
    setProgress(null)
    setStatus(null)
    try {
      const count = await importHistory(
        file,
        merge ? 'merge' : 'replace',
        { minTurns, recentDays, includeImages },
        (processed, total) => setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
      showToast({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
      setFile(null)
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
      showToast({ key: 'historyImportFailed', type: 'error' })
      setFile(null)
    } finally {
      importing.current = false
      setBusy(false)
      setProgress(null)
    }
  }

  const cancel = () => {
    if (busy) {
      return
    }
    setFile(null)
  }

  return {
    file,
    busy,
    progress,
    status,
    merge,
    setMerge,
    includeImages,
    setIncludeImages,
    minTurns,
    setMinTurns,
    recentDays,
    setRecentDays,
    select: setFile,
    cancel,
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <SettingCell
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <IconUploadOutline14 />
            {t('upload')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
