import { privateAddress } from './team'

// Hints only. Interface names cannot prove reachability from a teammate's machine.
export function rankNetworks(
  interfaces: Record<string, { address: string; internal: boolean }[] | undefined>
) {
  const used = new Set<string>()
  return Object.entries(interfaces)
    .flatMap(([name, entries]) => {
      const virtual =
        /virtual|vmware|vethernet|wsl|virtualbox|vbox|hyper-v|docker|tailscale|zerotier|wireguard|vpn|tap-|tun\b|虚拟/i.test(
          name
        )
      return (entries ?? [])
        .filter((n) => !n.internal && privateAddress(n.address))
        .map(({ address }) => ({ name, address, virtual }))
    })
    .sort((a, b) => Number(a.virtual) - Number(b.virtual))
    .filter(({ address }) => {
      if (used.has(address)) return false
      used.add(address)
      return true
    })
}
