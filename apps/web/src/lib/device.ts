import type { DeviceDto } from "@statesync/shared";

export function describeBrowser(agent = navigator.userAgent): { browser: string; os: string; type: DeviceDto["type"]; name: string } {
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const os = /iPad|iPhone/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Mac OS/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "Unknown OS";
  const type = /iPad|Tablet/.test(agent) ? "tablet" : /Mobi|iPhone/.test(agent) ? "phone" : "laptop";
  return { browser, os, type, name: `${browser} on ${os}` };
}
