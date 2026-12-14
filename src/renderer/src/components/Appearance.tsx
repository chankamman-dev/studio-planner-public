import { previewWheel, wheelSoundOptions, type WheelSound } from '../utils/wheelSound'
import { Check, Monitor, Moon, Sun, Eye, Sparkles, Volume2, VolumeX } from 'lucide-react'
import {
  accentOptions,
  motionOptions,
  setAppearance,
  themeOptions,
  useAppearance,
  useReducedMotion,
  play,
  spring
} from '../utils/motion'
import { Pai } from './Pai'

export function Appearance() {
  const value = useAppearance()
  const reduced = useReducedMotion()
  return (
    <div className="personal-style">
      <div className="settings-line">
        <h2>外观与动效</h2>
        <small>仅在这台设备上生效</small>
      </div>
      <div className="style-themes" role="group" aria-label="界面主题">
        {(['light', 'dark', 'system'] as const).map((theme, i) => {
          const Icon = [Sun, Moon, Monitor][i]
          return (
            <button
              key={theme}
              aria-pressed={value.theme === theme}
              data-sample={theme}
              onClick={() => setAppearance({ theme })}
            >
              <div className="theme-mini">
                <i />
                <i />
                <i />
                <i />
              </div>
              <span>
                <Icon size={15} />
                {themeOptions[theme]} {value.theme === theme && <Check size={15} />}
              </span>
            </button>
          )
        })}
      </div>
      <div className="settings-line rule-row">
        <div>
          <strong>强调色</strong>
          <small>保留项目本身的排期颜色</small>
        </div>
        <div className="color-options">
          {(Object.keys(accentOptions) as Array<keyof typeof accentOptions>).map((accent) => (
            <button
              key={accent}
              data-accent={accent}
              title={accentOptions[accent]}
              aria-label={accentOptions[accent]}
              aria-pressed={value.accent === accent}
              onClick={() => setAppearance({ accent })}
            >
              {value.accent === accent && <Check size={15} />}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-line rule-row">
        <div>
          <strong>
            <Sparkles size={15} /> 交互动效
          </strong>
          <small>
            {reduced ? '系统已启用减少动态效果，当前关闭动效。' : '简洁模式只保留淡入和状态反馈。'}
          </small>
        </div>
        <div className="motion-options" role="group" aria-label="交互动效">
          {(Object.keys(motionOptions) as Array<keyof typeof motionOptions>).map((motion) => (
            <button
              key={motion}
              aria-pressed={value.motion === motion}
              onClick={(e) => {
                setAppearance({ motion })
                play(
                  e.currentTarget.closest('.personal-style')?.querySelector('.pai') ?? null,
                  [{ rotate: '0deg' }, { rotate: '-13deg', scale: '1.2' }, { rotate: '0deg' }],
                  380,
                  spring
                )
              }}
            >
              {motionOptions[motion]}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-line rule-row">
        <div>
          <strong>
            {value.wheelSound === 'off' ? <VolumeX size={15} /> : <Volume2 size={15} />} 滚轮音效
          </strong>
          <small>点选「轻柔」或「清晰」试听时间轴滚轮。</small>
        </div>
        <div className="motion-options" role="group" aria-label="滚轮音效">
          {(Object.keys(wheelSoundOptions) as WheelSound[]).map((level) => (
            <button
              key={level}
              type="button"
              data-wheel-sound={level}
              aria-pressed={value.wheelSound === level}
              onClick={() => {
                setAppearance({ wheelSound: level })
                previewWheel(level)
              }}
            >
              {wheelSoundOptions[level]}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-line rule-row">
        <div>
          <strong>
            <Eye size={15} /> 悬停预览
          </strong>
          <small>停留在项目上时，显示封面、排期与节点。</small>
        </div>
        <Pai size={30} mood={value.hover ? 'happy' : 'quiet'} />
        <button
          className="rule-switch"
          role="switch"
          aria-label="悬停预览"
          aria-checked={value.hover}
          onClick={() => setAppearance({ hover: !value.hover })}
        >
          <span />
        </button>
      </div>
    </div>
  )
}
