import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { getNetwork, setSharing, type NetworkInfo } from '../api'

/**
 * Shows the address a tablet should open, on the machine running the backend.
 *
 * Finding your own LAN IP is the one genuinely fiddly step in getting this onto
 * a second device, so the app reads it out rather than sending you to network
 * settings.
 *
 * By default the app only answers this computer, because it has no password.
 * The switch here lets the local network in while the app runs, so deciding on a
 * tablet halfway through does not mean starting over.
 *
 * Hidden when already viewing over the network — at that point you have clearly
 * found the address.
 */
export default function NetworkPanel() {
  const { t } = useI18n()
  const [info, setInfo] = useState<NetworkInfo | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  /** Bumped by the switch, so an answer from before it cannot undo it. */
  const epoch = useRef(0)

  const onLocalhost = /^(localhost|127\.|\[?::1)/.test(window.location.hostname)

  useEffect(() => {
    if (!onLocalhost) return
    getNetwork().then(setInfo, () => setInfo(null))
  }, [onLocalhost])

  // The addresses can change under an open page: Tailscale is switched on later,
  // or the computer joins another Wi-Fi. Asking also makes the server follow.
  useEffect(() => {
    if (!onLocalhost || !open) return
    const refresh = () => {
      if (document.hidden) return
      const asked = epoch.current
      getNetwork().then(
        (next) => asked === epoch.current && setInfo(next),
        () => {}, // the app's own banner reports a lost connection
      )
    }
    refresh()
    const timer = setInterval(refresh, 10_000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [onLocalhost, open])

  const urls = info?.urls ?? []
  // Only an https:// address is a secure context, and only a secure context
  // can install to a home screen or work offline.
  const secureTailscale = !!info?.tailscale?.startsWith('https://')
  if (!onLocalhost || !info?.canShare) return null

  const share = async (lan: boolean) => {
    epoch.current++
    setBusy(true)
    setFailed(false)
    try {
      const next = await setSharing(lan)
      epoch.current++
      setInfo(next)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(url)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      // Clipboard needs permission in some browsers; the URL is on screen
      // either way, which is the point.
    }
  }

  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium text-slate-600">
        {t('network.title')}
      </summary>

      {/* Offered first, and visually ahead of the LAN list, because it is
          strictly better: the name survives the router handing out a new
          address, and it works from outside the house. */}
      {info.tailscale && (
        <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-2">
          <p className="font-medium text-sky-900">{t('network.tailscaleTitle')}</p>
          <p className="mt-1 text-sky-800">
            {secureTailscale ? t('network.tailscaleSecure') : t('network.tailscalePlain')}
          </p>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 break-all rounded bg-white px-2 py-1 font-mono text-slate-800">
              {info.tailscale}
            </code>
            <button
              onClick={() => copy(info.tailscale!)}
              className="shrink-0 rounded border border-sky-300 bg-white px-2 py-1 text-sky-700 hover:bg-sky-100"
            >
              {copied === info.tailscale ? t('network.copied') : t('network.copy')}
            </button>
          </div>
        </div>
      )}

      {/* The intro says "open one of these" — only true when there are some. */}
      {urls.length > 0 && (
        <p className="mt-2 text-slate-500">
          {info.tailscale ? t('network.introAlso') : t('network.intro')}
        </p>
      )}


      <ul className="mt-2 space-y-1">
        {urls.map((url) => (
          <li key={url} className="flex items-center gap-2">
            <code className="flex-1 rounded bg-white px-2 py-1 font-mono text-slate-800">
              {url}
            </code>
            <button
              onClick={() => copy(url)}
              className="shrink-0 rounded border border-slate-300 px-2 py-1 text-slate-600 hover:bg-white"
            >
              {copied === url ? t('network.copied') : t('network.copy')}
            </button>
          </li>
        ))}
      </ul>

      {/* Said plainly rather than discovered later: a service worker needs a
          secure context, and a LAN address over plain HTTP is not one. Moot
          once there is an https:// address above, which is the point of it. */}
      {urls.length > 0 && !secureTailscale && <p className="mt-2 text-amber-700">{t('network.httpsNote')}</p>}
      {!info.lan && <p className="mt-2 text-slate-600">{t('network.off')}</p>}
      {info.lan && <p className="mt-1 text-slate-500">{t('network.securityNote')}</p>}
      {info.lan && <p className="mt-1 text-slate-500">{t('network.onNote')}</p>}
      {failed && (
        <p role="alert" className="mt-2 text-red-700">
          {t('network.failed')}
        </p>
      )}
      <button
        onClick={() => share(!info.lan)}
        disabled={busy}
        className={`mt-2 rounded-lg px-3 py-1.5 font-medium disabled:opacity-60 ${
          info.lan
            ? 'border border-slate-300 text-slate-700 hover:bg-white'
            : 'bg-sky-600 text-white hover:bg-sky-700'
        }`}
      >
        {info.lan ? t('network.stop') : t('network.allow')}
      </button>
    </details>
  )
}
