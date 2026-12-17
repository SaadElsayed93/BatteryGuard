using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace BatteryGuardNetProbe
{
    internal static class Program
    {
        private const string SESSION_NAME = "BatteryGuardNetProbe";
        private static readonly Guid KERNEL_NETWORK_GUID = new Guid("7DD42A49-5329-4832-8DFD-43D979153A88");
        private static readonly Guid DNS_CLIENT_GUID = new Guid("1C95126E-7EEA-49A9-A3FE-A378B03DDB4D");

        private const uint EVENT_TRACE_REAL_TIME_MODE = 0x00000100;
        private const uint EVENT_TRACE_CONTROL_STOP = 1;
        private const uint PROCESS_TRACE_MODE_REAL_TIME = 0x00000100;
        private const uint PROCESS_TRACE_MODE_EVENT_RECORD = 0x10000000;
        private const uint WNODE_FLAG_TRACED_GUID = 0x00020000;
        private const uint EVENT_CONTROL_CODE_ENABLE_PROVIDER = 1;
        private const byte TRACE_LEVEL_INFORMATION = 4;

        private static string _outDir;
        private static string _stateFile;
        private static string _stopFlagFile;
        private static string _pidFile;
        private static int _parentPid = 0;
        private static readonly string _sessionId = Guid.NewGuid().ToString("N").Substring(0, 12);
        private static readonly long _startedAtMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private static volatile bool _stopping = false;
        private static ulong _traceHandle = 0;
        private static ulong _sessionHandle = 0;

        // Live Stats (thread-safe via lock on _statsLock; ETW ProcessTrace callback is single-threaded anyway!)
        private static readonly object _statsLock = new object();
        private static readonly Dictionary<string, AppStat> _apps = new Dictionary<string, AppStat>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, SiteStat> _sites = new Dictionary<string, SiteStat>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, CatStat> _cats = new Dictionary<string, CatStat>(StringComparer.OrdinalIgnoreCase);
        private static long _vpnTunnelRx = 0;
        private static long _vpnTunnelTx = 0;
        private static long _totalEvents = 0;
        private static long _dnsEvents = 0;

        // Caches
        private static readonly ConcurrentDictionary<uint, ProcInfo> _pidCache = new ConcurrentDictionary<uint, ProcInfo>();
        private static readonly ConcurrentDictionary<string, DnsEntry> _ipToDomain = new ConcurrentDictionary<string, DnsEntry>(StringComparer.OrdinalIgnoreCase);
        private static readonly HashSet<uint> _localIpv4s = new HashSet<uint>();
        private static long _lastLocalIpRefresh = 0;

        private static readonly HashSet<string> VPN_CORE_PROCS = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "karingservice", "karing", "sing-box", "singbox", "v2ray", "xray",
            "clash", "clash-meta", "mihomo", "hiddify", "hiddifycli", "nekobox",
            "nekoray", "wireguard", "openvpn", "outline-client", "warp-svc", "psiphon3"
        };

        private static readonly Dictionary<string, string> FRIENDLY_APPS = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { "chrome", "Google Chrome" },
            { "msedge", "Microsoft Edge" },
            { "firefox", "Mozilla Firefox" },
            { "brave", "Brave Browser" },
            { "opera", "Opera Browser" },
            { "vivaldi", "Vivaldi" },
            { "discord", "Discord" },
            { "telegram", "Telegram" },
            { "whatsapp", "WhatsApp" },
            { "steam", "Steam" },
            { "steamwebhelper", "Steam" },
            { "epicgameslauncher", "Epic Games" },
            { "riotclientservices", "Riot Client" },
            { "valorant-win64-shipping", "VALORANT" },
            { "league of legends", "League of Legends" },
            { "appmarket", "GameLoop / PUBG" },
            { "androidemulatorex", "GameLoop / PUBG" },
            { "androidemulator", "GameLoop / PUBG" },
            { "syzs_dl_svr", "GameLoop Downloader" },
            { "aow_exe", "GameLoop Engine" },
            { "idman", "Internet Download Manager" },
            { "qbittorrent", "qBittorrent" },
            { "utorrent", "uTorrent" },
            { "fdm", "Free Download Manager" },
            { "spotify", "Spotify" },
            { "vlc", "VLC Media Player" },
            { "code", "VS Code" },
            { "antigravity", "Antigravity IDE" },
            { "language_server_windows_x64", "Antigravity AI" },
            { "node", "Node.js" },
            { "python", "Python" },
            { "git", "Git" },
            { "git-remote-https", "Git" },
            { "svchost", "Windows Services" },
            { "system", "Windows System" },
            { "msedgewebview2", "Edge WebView" },
            { "onedrive", "OneDrive" },
            { "zoom", "Zoom" },
            { "teams", "Microsoft Teams" },
            { "ms-teams", "Microsoft Teams" },
            { "robloxplayerbeta", "Roblox" },
            { "minecraft.windows", "Minecraft" },
            { "javaw", "Java / Minecraft" },
            { "fortniteclient-win64-shipping", "Fortnite" },
            { "cs2", "Counter-Strike 2" },
            { "dota2", "Dota 2" },
            { "gta5", "GTA V" },
            { "ea desktop", "EA App" },
            { "eadesktop", "EA App" },
            { "upc", "Ubisoft Connect" },
            { "battle.net", "Battle.net" },
            { "batteryguard desktop hub", "BatteryGuard Hub" }
        };

        private static readonly Dictionary<string, string> PROC_FALLBACK_DOMAIN = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { "telegram", "telegram.org" },
            { "discord", "discord.com" },
            { "whatsapp", "whatsapp.com" },
            { "steam", "steampowered.com" },
            { "steamwebhelper", "steampowered.com" },
            { "appmarket", "gameloop / pubg" },
            { "androidemulatorex", "gameloop / pubg" },
            { "androidemulator", "gameloop / pubg" },
            { "syzs_dl_svr", "gameloop / pubg" },
            { "valorant-win64-shipping", "riotgames.com" },
            { "riotclientservices", "riotgames.com" },
            { "epicgameslauncher", "epicgames.com" },
            { "spotify", "spotify.com" },
            { "robloxplayerbeta", "roblox.com" },
            { "onedrive", "onedrive.live.com" },
            { "zoom", "zoom.us" },
            { "teams", "teams.microsoft.com" },
            { "ms-teams", "teams.microsoft.com" },
            { "language_server_windows_x64", "googleapis.com" },
            { "antigravity", "googleapis.com" }
        };

        private static readonly Dictionary<string, string> PROC_CATEGORY = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { "steam", "games" }, { "steamwebhelper", "games" }, { "epicgameslauncher", "games" },
            { "riotclientservices", "games" }, { "valorant-win64-shipping", "games" },
            { "league of legends", "games" }, { "appmarket", "games" }, { "androidemulatorex", "games" },
            { "androidemulator", "games" }, { "syzs_dl_svr", "games" }, { "aow_exe", "games" },
            { "robloxplayerbeta", "games" }, { "minecraft.windows", "games" }, { "fortniteclient-win64-shipping", "games" },
            { "cs2", "games" }, { "dota2", "games" }, { "gta5", "games" }, { "eadesktop", "games" },
            { "upc", "games" }, { "battle.net", "games" },
            { "telegram", "chat" }, { "whatsapp", "chat" }, { "discord", "chat" }, { "zoom", "chat" },
            { "teams", "chat" }, { "ms-teams", "chat" },
            { "idman", "downloads" }, { "qbittorrent", "downloads" }, { "utorrent", "downloads" },
            { "fdm", "downloads" }, { "onedrive", "downloads" }, { "svchost", "downloads" },
            { "spotify", "video" }, { "vlc", "video" },
            { "code", "dev_ai" }, { "antigravity", "dev_ai" }, { "language_server_windows_x64", "dev_ai" },
            { "git", "dev_ai" }, { "git-remote-https", "dev_ai" }, { "node", "dev_ai" }, { "python", "dev_ai" }
        };

        private static readonly Regex IP_REGEX = new Regex(@"(?:^|[^0-9a-fA-F:])((?:\d{1,3}\.){3}\d{1,3})(?:[^0-9]|$)", RegexOptions.Compiled);

        private class ProcInfo
        {
            public string RawName;
            public string FriendlyName;
            public bool IsVpnCore;
            public long Ts;
        }

        private class DnsEntry
        {
            public string RawHost;
            public string Site;
            public string Category;
            public long Ts;
        }

        private class AppStat
        {
            public string Key;
            public string Name;
            public string Category;
            public long Rx;
            public long Tx;
            public Dictionary<string, long> TopSites = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        }

        private class SiteStat
        {
            public string Domain;
            public string Category;
            public long Rx;
            public long Tx;
            public Dictionary<string, long> ByApp = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        }

        private class CatStat
        {
            public string Category;
            public long Rx;
            public long Tx;
        }

        public static int Main(string[] args)
        {
            _outDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "batteryguard-desktop", "hub");
            bool stopOnly = false;

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--out-dir" && i + 1 < args.Length) _outDir = args[++i];
                else if (args[i] == "--parent-pid" && i + 1 < args.Length) int.TryParse(args[++i], out _parentPid);
                else if (args[i] == "--stop") stopOnly = true;
            }

            Directory.CreateDirectory(_outDir);
            _stateFile = Path.Combine(_outDir, "pc_probe_state.json");
            _stopFlagFile = Path.Combine(_outDir, "pc_probe_stop.flag");
            _pidFile = Path.Combine(_outDir, "pc_probe.pid");

            if (stopOnly)
            {
                try { File.WriteAllText(_stopFlagFile, DateTime.UtcNow.ToString("o")); } catch { }
                StopExistingSession();
                return 0;
            }

            // Clear old stop flag
            try { if (File.Exists(_stopFlagFile)) File.Delete(_stopFlagFile); } catch { }

            // Ensure single instance & clean any stale ETW session
            StopExistingSession();
            RefreshLocalIps();

            try { File.WriteAllText(_pidFile, Process.GetCurrentProcess().Id.ToString()); } catch { }

            Console.CancelKeyPress += (s, e) => { e.Cancel = true; RequestStop(); };
            AppDomain.CurrentDomain.ProcessExit += (s, e) => { CleanupSession(); };

            uint status = StartEtwSession();
            if (status != 0)
            {
                WriteStatusJson(false, "ETW StartTrace failed with error " + status + " (Admin privileges required)");
                return (int)status;
            }

            // Start flush + watchdog thread
            Thread flusher = new Thread(FlushLoop) { IsBackground = true };
            flusher.Start();

            // Write initial active heartbeat right away
            WriteStatusJson(true, null);

            // Blocking real-time ETW consumer loop
            try
            {
                OpenAndProcessTrace();
            }
            catch (Exception ex)
            {
                WriteStatusJson(false, "ProcessTrace exception: " + ex.Message);
            }
            finally
            {
                _stopping = true;
                CleanupSession();
                try { if (File.Exists(_pidFile)) File.Delete(_pidFile); } catch { }
            }

            return 0;
        }

        private static void RequestStop()
        {
            _stopping = true;
            CleanupSession();
        }

        private static void FlushLoop()
        {
            int tick = 0;
            while (!_stopping)
            {
                Thread.Sleep(2500);
                tick++;
                if (_stopping) break;

                try
                {
                    if (File.Exists(_stopFlagFile))
                    {
                        try { File.Delete(_stopFlagFile); } catch { }
                        RequestStop();
                        break;
                    }
                    if (_parentPid > 0)
                    {
                        try { Process.GetProcessById(_parentPid); }
                        catch
                        {
                            // Parent exited -> stop probe cleanly
                            RequestStop();
                            break;
                        }
                    }
                    if (tick % 24 == 0) RefreshLocalIps(); // every ~60s
                    WriteStatusJson(true, null);
                }
                catch { }
            }
        }

        private static void RefreshLocalIps()
        {
            try
            {
                long now = Environment.TickCount;
                if (now - _lastLocalIpRefresh < 5000 && _localIpv4s.Count > 0) return;
                _lastLocalIpRefresh = now;
                var next = new HashSet<uint>();
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    var props = ni.GetIPProperties();
                    foreach (var ua in props.UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
                        {
                            byte[] b = ua.Address.GetAddressBytes();
                            uint ip = BitConverter.ToUInt32(b, 0);
                            next.Add(ip);
                        }
                    }
                }
                lock (_localIpv4s)
                {
                    _localIpv4s.Clear();
                    foreach (var ip in next) _localIpv4s.Add(ip);
                }
            }
            catch { }
        }

        private static bool IsLocalOrLoopbackIpv4(uint ip)
        {
            byte b0 = (byte)(ip & 0xFF);
            byte b1 = (byte)((ip >> 8) & 0xFF);
            if (b0 == 127 || b0 == 0 || b0 == 255) return true; // loopback / broadcast
            if (b0 == 169 && b1 == 254) return true; // link-local
            if (b0 >= 224) return true; // multicast
            lock (_localIpv4s)
            {
                if (_localIpv4s.Contains(ip)) return true;
            }
            return false;
        }

        private static bool IsPrivateLanIpv4(uint ip)
        {
            byte b0 = (byte)(ip & 0xFF);
            byte b1 = (byte)((ip >> 8) & 0xFF);
            if (b0 == 192 && b1 == 168) return true;
            if (b0 == 10) return true;
            if (b0 == 172 && b1 >= 16 && b1 <= 31) return true;
            return false;
        }

        private static string Ipv4ToString(uint ip)
        {
            return ((ip) & 0xFF) + "." + ((ip >> 8) & 0xFF) + "." + ((ip >> 16) & 0xFF) + "." + ((ip >> 24) & 0xFF);
        }

        private static ushort Swap16(ushort v)
        {
            return (ushort)((v >> 8) | (v << 8));
        }

        private static ProcInfo GetProcInfo(uint pid)
        {
            long now = Environment.TickCount;
            ProcInfo cached;
            if (_pidCache.TryGetValue(pid, out cached) && (now - cached.Ts) < 60000)
                return cached;

            string raw = "system";
            if (pid == 0 || pid == 4) raw = "system";
            else
            {
                try
                {
                    using (var p = Process.GetProcessById((int)pid))
                    {
                        raw = p.ProcessName;
                    }
                }
                catch
                {
                    if (cached != null) return cached;
                    raw = "pid-" + pid;
                }
            }

            string key = raw.ToLowerInvariant();
            string friendly;
            if (!FRIENDLY_APPS.TryGetValue(key, out friendly))
            {
                friendly = raw;
            }

            bool isVpn = VPN_CORE_PROCS.Contains(key);
            var info = new ProcInfo { RawName = key, FriendlyName = friendly, IsVpnCore = isVpn, Ts = now };
            if (_pidCache.Count > 4000) _pidCache.Clear();
            _pidCache[pid] = info;
            return info;
        }

        private static string NormalizeSite(string host)
        {
            if (string.IsNullOrWhiteSpace(host)) return null;
            string h = host.Trim().TrimEnd('.').ToLowerInvariant();
            if (h.Length < 3 || h.IndexOf('.') < 0) return null;
            if (h.EndsWith(".local") || h.EndsWith(".arpa") || h.EndsWith(".lan") || h.EndsWith(".home")) return null;

            // Collapse major CDNs & multi-domain services into clean recognizable site names
            if (EndsWithDomain(h, "googlevideo.com") || EndsWithDomain(h, "youtube.com") || EndsWithDomain(h, "ytimg.com") || EndsWithDomain(h, "youtu.be") || EndsWithDomain(h, "youtubei.googleapis.com"))
                return "youtube.com";
            if (EndsWithDomain(h, "fbcdn.net") || EndsWithDomain(h, "facebook.com") || EndsWithDomain(h, "fbsbx.com") || EndsWithDomain(h, "fb.com") || EndsWithDomain(h, "messenger.com"))
                return "facebook.com";
            if (EndsWithDomain(h, "cdninstagram.com") || EndsWithDomain(h, "instagram.com"))
                return "instagram.com";
            if (EndsWithDomain(h, "tiktokcdn.com") || EndsWithDomain(h, "tiktokv.com") || EndsWithDomain(h, "tiktok.com") || EndsWithDomain(h, "tiktokcdn-eu.com") || EndsWithDomain(h, "tiktokcdn-us.com") || EndsWithDomain(h, "byteoversea.com") || EndsWithDomain(h, "ibytedtos.com") || EndsWithDomain(h, "muscdn.com"))
                return "tiktok.com";
            if (EndsWithDomain(h, "whatsapp.net") || EndsWithDomain(h, "whatsapp.com"))
                return "whatsapp.com";
            if (EndsWithDomain(h, "nflxvideo.net") || EndsWithDomain(h, "nflxext.com") || EndsWithDomain(h, "nflximg.net") || EndsWithDomain(h, "netflix.com"))
                return "netflix.com";
            if (EndsWithDomain(h, "ttvnw.net") || EndsWithDomain(h, "twitch.tv") || EndsWithDomain(h, "jtvnw.net"))
                return "twitch.tv";
            if (EndsWithDomain(h, "shahid.net") || EndsWithDomain(h, "mbc.net"))
                return "shahid.mbc.net";
            if (EndsWithDomain(h, "watchit.com"))
                return "watchit.com";
            if (EndsWithDomain(h, "steamcontent.com") || EndsWithDomain(h, "steampowered.com") || EndsWithDomain(h, "steamstatic.com") || EndsWithDomain(h, "steamcommunity.com"))
                return "steampowered.com";
            if (EndsWithDomain(h, "discordapp.com") || EndsWithDomain(h, "discordapp.net") || EndsWithDomain(h, "discord.gg") || EndsWithDomain(h, "discord.com") || EndsWithDomain(h, "discord.media"))
                return "discord.com";
            if (EndsWithDomain(h, "twimg.com") || EndsWithDomain(h, "twitter.com") || EndsWithDomain(h, "x.com"))
                return "x.com";
            if (EndsWithDomain(h, "t.me") || EndsWithDomain(h, "telegram.org") || EndsWithDomain(h, "telesco.pe"))
                return "telegram.org";
            if (EndsWithDomain(h, "pubgmobile.com") || EndsWithDomain(h, "igamecj.com") || EndsWithDomain(h, "gcloudsdk.com") || EndsWithDomain(h, "gameloop.com") || EndsWithDomain(h, "syzs.qq.com"))
                return "pubgmobile.com";
            if (EndsWithDomain(h, "riotgames.com") || EndsWithDomain(h, "playvalorant.com") || EndsWithDomain(h, "riotcdn.net") || EndsWithDomain(h, "pvp.net"))
                return "riotgames.com";
            if (EndsWithDomain(h, "epicgames.com") || EndsWithDomain(h, "epicgames.dev") || EndsWithDomain(h, "unrealengine.com") || EndsWithDomain(h, "ol.epicgames.com"))
                return "epicgames.com";
            if (EndsWithDomain(h, "roblox.com") || EndsWithDomain(h, "rbxcdn.com"))
                return "roblox.com";
            if (EndsWithDomain(h, "windowsupdate.com") || EndsWithDomain(h, "delivery.mp.microsoft.com") || EndsWithDomain(h, "update.microsoft.com"))
                return "windowsupdate.com";
            if (EndsWithDomain(h, "githubusercontent.com") || EndsWithDomain(h, "github.com") || EndsWithDomain(h, "githubassets.com"))
                return "github.com";
            if (EndsWithDomain(h, "chatgpt.com") || EndsWithDomain(h, "openai.com") || EndsWithDomain(h, "oaistatic.com") || EndsWithDomain(h, "oaiusercontent.com"))
                return "chatgpt.com";
            if (EndsWithDomain(h, "claude.ai") || EndsWithDomain(h, "anthropic.com"))
                return "claude.ai";
            if (EndsWithDomain(h, "gemini.google.com") || EndsWithDomain(h, "generativelanguage.googleapis.com"))
                return "gemini.google.com";
            if (EndsWithDomain(h, "spotify.com") || EndsWithDomain(h, "scdn.co"))
                return "spotify.com";
            if (EndsWithDomain(h, "snapchat.com") || EndsWithDomain(h, "sc-cdn.net"))
                return "snapchat.com";
            if (EndsWithDomain(h, "redd.it") || EndsWithDomain(h, "reddit.com") || EndsWithDomain(h, "redditmedia.com") || EndsWithDomain(h, "redditstatic.com"))
                return "reddit.com";
            if (EndsWithDomain(h, "google.com") || EndsWithDomain(h, "gstatic.com") || EndsWithDomain(h, "googleusercontent.com"))
                return "google.com";
            if (EndsWithDomain(h, "googleapis.com"))
                return "googleapis.com";
            if (EndsWithDomain(h, "microsoft.com") || EndsWithDomain(h, "msftconnecttest.com") || EndsWithDomain(h, "live.com") || EndsWithDomain(h, "office.com") || EndsWithDomain(h, "bing.com"))
                return "microsoft.com";

            // Generic eTLD+1 extraction (keep last 2 labels, or 3 for .co.uk / .com.eg / etc.)
            string[] parts = h.Split('.');
            if (parts.Length >= 3)
            {
                string last2 = parts[parts.Length - 2];
                if (last2 == "co" || last2 == "com" || last2 == "org" || last2 == "net" || last2 == "gov" || last2 == "edu")
                {
                    return parts[parts.Length - 3] + "." + last2 + "." + parts[parts.Length - 1];
                }
                return parts[parts.Length - 2] + "." + parts[parts.Length - 1];
            }
            return h;
        }

        private static bool EndsWithDomain(string host, string dom)
        {
            return host.Equals(dom, StringComparison.Ordinal) || host.EndsWith("." + dom, StringComparison.Ordinal);
        }

        private static string ClassifyDomain(string site)
        {
            if (string.IsNullOrEmpty(site)) return "browsing";
            string s = site.ToLowerInvariant();
            if (s == "youtube.com" || s == "netflix.com" || s == "twitch.tv" || s == "shahid.mbc.net" || s == "watchit.com" || s == "spotify.com" || s.Contains("vimeo") || s.Contains("dailymotion") || s.Contains("egybest") || s.Contains("mycima") || s.Contains("wecima") || s.Contains("cima") || s.Contains("akwam") || s.Contains("iptv") || s.Contains("soundcloud") || s.Contains("anghami"))
                return "video";
            if (s == "facebook.com" || s == "instagram.com" || s == "tiktok.com" || s == "x.com" || s == "snapchat.com" || s == "reddit.com" || s.Contains("threads.net") || s.Contains("linkedin.com") || s.Contains("pinterest.com"))
                return "social";
            if (s == "steampowered.com" || s == "pubgmobile.com" || s == "gameloop / pubg" || s == "riotgames.com" || s == "epicgames.com" || s == "roblox.com" || s.Contains("xbox") || s.Contains("playstation") || s.Contains("ea.com") || s.Contains("ubisoft") || s.Contains("blizzard") || s.Contains("minecraft") || s.Contains("fortnite") || s.Contains("activision") || s.Contains("supercell") || s.Contains("tencent"))
                return "games";
            if (s == "whatsapp.com" || s == "telegram.org" || s == "discord.com" || s == "zoom.us" || s.Contains("teams.microsoft") || s.Contains("skype.com"))
                return "chat";
            if (s == "windowsupdate.com" || s.Contains("mediafire") || s.Contains("mega.nz") || s.Contains("onedrive") || s.Contains("dropbox") || s.Contains("drive.google") || s.Contains("archive.org") || s.Contains("torrent") || s.Contains("akamai") || s.Contains("fastly"))
                return "downloads";
            if (s == "github.com" || s == "chatgpt.com" || s == "claude.ai" || s == "gemini.google.com" || s == "googleapis.com" || s.Contains("stackoverflow") || s.Contains("npmjs") || s.Contains("pypi") || s.Contains("docker") || s.Contains("visualstudio") || s.Contains("cursor") || s.Contains("perplexity"))
                return "dev_ai";
            return "browsing";
        }

        private static string GuessDomainFromIp(string ipStr)
        {
            if (ipStr.StartsWith("149.154.") || ipStr.StartsWith("91.108.")) return "telegram.org";
            if (ipStr.StartsWith("157.240.") || ipStr.StartsWith("31.13.") || ipStr.StartsWith("185.60.216.")) return "facebook.com";
            if (ipStr.StartsWith("162.159.135.") || ipStr.StartsWith("162.159.136.") || ipStr.StartsWith("162.159.137.") || ipStr.StartsWith("162.159.138.")) return "discord.com";
            if (ipStr.StartsWith("155.133.") || ipStr.StartsWith("162.254.192.") || ipStr.StartsWith("162.254.193.")) return "steampowered.com";
            return null;
        }

        private static void RecordTraffic(uint pid, long bytes, bool isRx, string remoteIp, ushort remotePort)
        {
            if (bytes <= 0) return;
            var proc = GetProcInfo(pid);
            if (proc.IsVpnCore)
            {
                lock (_statsLock)
                {
                    if (isRx) _vpnTunnelRx += bytes;
                    else _vpnTunnelTx += bytes;
                }
                return;
            }

            string site = null;
            string cat = null;

            DnsEntry dns;
            if (!string.IsNullOrEmpty(remoteIp) && _ipToDomain.TryGetValue(remoteIp, out dns))
            {
                site = dns.Site;
                cat = dns.Category;
            }
            if (site == null && !string.IsNullOrEmpty(remoteIp))
            {
                string guessed = GuessDomainFromIp(remoteIp);
                if (guessed != null)
                {
                    site = guessed;
                    cat = ClassifyDomain(guessed);
                }
            }
            if (site == null)
            {
                string procDom;
                if (PROC_FALLBACK_DOMAIN.TryGetValue(proc.RawName, out procDom))
                {
                    site = procDom;
                    cat = ClassifyDomain(procDom);
                }
            }

            if (cat == null)
            {
                if (!PROC_CATEGORY.TryGetValue(proc.RawName, out cat))
                    cat = "browsing";
            }

            string finalSite = site ?? (remoteIp != null ? (proc.FriendlyName + " (" + remoteIp + ")") : proc.FriendlyName);

            lock (_statsLock)
            {
                _totalEvents++;

                AppStat aStat;
                if (!_apps.TryGetValue(proc.RawName, out aStat))
                {
                    string aCat;
                    if (!PROC_CATEGORY.TryGetValue(proc.RawName, out aCat)) aCat = cat;
                    aStat = new AppStat { Key = proc.RawName, Name = proc.FriendlyName, Category = aCat };
                    _apps[proc.RawName] = aStat;
                }
                if (isRx) aStat.Rx += bytes; else aStat.Tx += bytes;

                if (site != null)
                {
                    long curS;
                    aStat.TopSites.TryGetValue(site, out curS);
                    aStat.TopSites[site] = curS + bytes;
                }

                SiteStat sStat;
                if (!_sites.TryGetValue(finalSite, out sStat))
                {
                    sStat = new SiteStat { Domain = finalSite, Category = cat };
                    _sites[finalSite] = sStat;
                }
                if (isRx) sStat.Rx += bytes; else sStat.Tx += bytes;
                long curA;
                sStat.ByApp.TryGetValue(proc.FriendlyName, out curA);
                sStat.ByApp[proc.FriendlyName] = curA + bytes;

                CatStat cStat;
                if (!_cats.TryGetValue(cat, out cStat))
                {
                    cStat = new CatStat { Category = cat };
                    _cats[cat] = cStat;
                }
                if (isRx) cStat.Rx += bytes; else cStat.Tx += bytes;
            }
        }

        private static void HandleDnsEvent(EVENT_RECORD rec)
        {
            ushort id = rec.EventHeader.EventDescriptor.Id;
            if (id != 3008 && id != 3018 && id != 3020) return;
            if (rec.UserData == IntPtr.Zero || rec.UserDataLength < 24) return;

            try
            {
                int len = rec.UserDataLength;
                byte[] buf = new byte[len];
                Marshal.Copy(rec.UserData, buf, 0, len);

                // First field (%1) is ALWAYS null-terminated UTF-16LE QueryName
                int qEnd = -1;
                for (int i = 0; i + 1 < len; i += 2)
                {
                    if (buf[i] == 0 && buf[i + 1] == 0) { qEnd = i; break; }
                }
                if (qEnd <= 0) return;
                string queryName = Encoding.Unicode.GetString(buf, 0, qEnd);
                string site = NormalizeSite(queryName);
                if (site == null) return;

                // Fixed 16-byte gap after QueryName null terminator for 3008, 3018, and 3020!
                int resStart = qEnd + 2 + 16;
                if (resStart >= len - 4) return;

                int rEnd = len;
                for (int i = resStart; i + 1 < len; i += 2)
                {
                    if (buf[i] == 0 && buf[i + 1] == 0) { rEnd = i; break; }
                }
                if (rEnd <= resStart) return;
                string results = Encoding.Unicode.GetString(buf, resStart, rEnd - resStart);
                if (string.IsNullOrWhiteSpace(results)) return;

                string cat = ClassifyDomain(site);
                long now = Environment.TickCount;
                var matches = IP_REGEX.Matches(results);
                if (matches.Count > 0)
                {
                    if (_ipToDomain.Count > 25000) _ipToDomain.Clear();
                    foreach (Match m in matches)
                    {
                        string ip = m.Groups[1].Value;
                        if (ip == "0.0.0.0" || ip.StartsWith("127.")) continue;
                        _ipToDomain[ip] = new DnsEntry { RawHost = queryName, Site = site, Category = cat, Ts = now };
                    }
                    Interlocked.Increment(ref _dnsEvents);
                }

                // Also extract IPv6 addresses separated by ';'
                string[] segs = results.Split(';');
                foreach (var seg in segs)
                {
                    string t = seg.Trim();
                    if (t.StartsWith("::ffff:", StringComparison.OrdinalIgnoreCase))
                    {
                        string ip4 = t.Substring(7);
                        _ipToDomain[ip4] = new DnsEntry { RawHost = queryName, Site = site, Category = cat, Ts = now };
                    }
                    else if (t.Contains(":") && !t.StartsWith("type:", StringComparison.OrdinalIgnoreCase))
                    {
                        IPAddress addr;
                        if (IPAddress.TryParse(t, out addr))
                        {
                            _ipToDomain[addr.ToString()] = new DnsEntry { RawHost = queryName, Site = site, Category = cat, Ts = now };
                        }
                    }
                }
            }
            catch { }
        }

        private static void HandleNetworkEvent(EVENT_RECORD rec)
        {
            ushort id = rec.EventHeader.EventDescriptor.Id;
            if (rec.UserData == IntPtr.Zero) return;

            try
            {
                // IPv4: 10=TcpSend, 11=TcpRecv, 42=UdpSend, 43=UdpRecv
                if (id == 10 || id == 11 || id == 42 || id == 43)
                {
                    if (rec.UserDataLength < 20) return;
                    uint pid = (uint)Marshal.ReadInt32(rec.UserData, 0);
                    uint size = (uint)Marshal.ReadInt32(rec.UserData, 4);
                    uint addr1 = (uint)Marshal.ReadInt32(rec.UserData, 8);  // daddr
                    uint addr2 = (uint)Marshal.ReadInt32(rec.UserData, 12); // saddr
                    ushort port1 = Swap16((ushort)Marshal.ReadInt16(rec.UserData, 16));
                    ushort port2 = Swap16((ushort)Marshal.ReadInt16(rec.UserData, 18));

                    if (size == 0 || size > 64 * 1024 * 1024) return;

                    bool isRx = (id == 11 || id == 43);
                    // On Send: addr1 is remote (daddr), addr2 is local (saddr)
                    // On Recv: addr2 is remote (saddr), addr1 is local (daddr)
                    uint remoteIp = isRx ? addr2 : addr1;
                    ushort remotePort = isRx ? port2 : port1;

                    // Double-check against local IP set in case of reversed direction
                    if (IsLocalOrLoopbackIpv4(remoteIp))
                    {
                        uint altIp = isRx ? addr1 : addr2;
                        if (IsLocalOrLoopbackIpv4(altIp)) return; // pure local/loopback traffic!
                        remoteIp = altIp;
                        remotePort = isRx ? port1 : port2;
                    }

                    // Skip local LAN traffic (e.g. phones syncing to Hub on 192.168.x.x:47830, SMB, mDNS)
                    // NOTE: Karing Fake-IPs are 198.18.0.0/15, which are NOT private LAN — they pass right through!
                    if (IsPrivateLanIpv4(remoteIp)) return;

                    RecordTraffic(pid, size, isRx, Ipv4ToString(remoteIp), remotePort);
                }
                // IPv6: 26=TcpSend, 27=TcpRecv, 58=UdpSend, 59=UdpRecv
                else if (id == 26 || id == 27 || id == 58 || id == 59)
                {
                    if (rec.UserDataLength < 44) return;
                    uint pid = (uint)Marshal.ReadInt32(rec.UserData, 0);
                    uint size = (uint)Marshal.ReadInt32(rec.UserData, 4);
                    if (size == 0 || size > 64 * 1024 * 1024) return;

                    bool isRx = (id == 27 || id == 59);
                    byte[] ipBytes = new byte[16];
                    Marshal.Copy(IntPtr.Add(rec.UserData, isRx ? 24 : 8), ipBytes, 0, 16);
                    var addr = new IPAddress(ipBytes);
                    if (IPAddress.IsLoopback(addr) || addr.IsIPv6LinkLocal || addr.IsIPv6Multicast) return;

                    ushort remotePort = Swap16((ushort)Marshal.ReadInt16(rec.UserData, isRx ? 42 : 40));
                    RecordTraffic(pid, size, isRx, addr.ToString(), remotePort);
                }
            }
            catch { }
        }

        private static void OnEventRecord(ref EVENT_RECORD rec)
        {
            if (_stopping) return;
            Guid prov = rec.EventHeader.ProviderId;
            if (prov == KERNEL_NETWORK_GUID)
            {
                HandleNetworkEvent(rec);
            }
            else if (prov == DNS_CLIENT_GUID)
            {
                HandleDnsEvent(rec);
            }
        }

        private static void WriteStatusJson(bool active, string error)
        {
            try
            {
                var sb = new StringBuilder(16384);
                sb.Append("{");
                sb.Append("\"active\":").Append(active ? "true" : "false").Append(",");
                sb.Append("\"session_id\":\"").Append(_sessionId).Append("\",");
                sb.Append("\"pid\":").Append(Process.GetCurrentProcess().Id).Append(",");
                sb.Append("\"started_at\":").Append(_startedAtMs).Append(",");
                sb.Append("\"updated_at\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Append(",");
                sb.Append("\"dns_cache_size\":").Append(_ipToDomain.Count).Append(",");
                sb.Append("\"dns_events\":").Append(Interlocked.Read(ref _dnsEvents)).Append(",");
                if (!string.IsNullOrEmpty(error))
                {
                    sb.Append("\"error\":\"").Append(EscJson(error)).Append("\",");
                }

                lock (_statsLock)
                {
                    sb.Append("\"total_events\":").Append(_totalEvents).Append(",");
                    sb.Append("\"vpn_tunnel_rx\":").Append(_vpnTunnelRx).Append(",");
                    sb.Append("\"vpn_tunnel_tx\":").Append(_vpnTunnelTx).Append(",");

                    // Apps (top 120 by total bytes)
                    sb.Append("\"apps\":[");
                    var topApps = _apps.Values.OrderByDescending(a => a.Rx + a.Tx).Take(120).ToList();
                    for (int i = 0; i < topApps.Count; i++)
                    {
                        var a = topApps[i];
                        if (i > 0) sb.Append(",");
                        sb.Append("{\"key\":\"").Append(EscJson(a.Key))
                          .Append("\",\"name\":\"").Append(EscJson(a.Name))
                          .Append("\",\"cat\":\"").Append(EscJson(a.Category))
                          .Append("\",\"rx\":").Append(a.Rx)
                          .Append(",\"tx\":").Append(a.Tx)
                          .Append(",\"total\":").Append(a.Rx + a.Tx)
                          .Append(",\"sites\":[");
                        var topS = a.TopSites.OrderByDescending(kv => kv.Value).Take(8).ToList();
                        for (int j = 0; j < topS.Count; j++)
                        {
                            if (j > 0) sb.Append(",");
                            sb.Append("{\"d\":\"").Append(EscJson(topS[j].Key)).Append("\",\"b\":").Append(topS[j].Value).Append("}");
                        }
                        sb.Append("]}");
                    }
                    sb.Append("],");

                    // Sites (top 160 by total bytes)
                    sb.Append("\"sites\":[");
                    var topSites = _sites.Values.OrderByDescending(s => s.Rx + s.Tx).Take(160).ToList();
                    for (int i = 0; i < topSites.Count; i++)
                    {
                        var s = topSites[i];
                        if (i > 0) sb.Append(",");
                        string topApp = s.ByApp.Count > 0 ? s.ByApp.OrderByDescending(kv => kv.Value).First().Key : "";
                        sb.Append("{\"domain\":\"").Append(EscJson(s.Domain))
                          .Append("\",\"cat\":\"").Append(EscJson(s.Category))
                          .Append("\",\"app\":\"").Append(EscJson(topApp))
                          .Append("\",\"rx\":").Append(s.Rx)
                          .Append(",\"tx\":").Append(s.Tx)
                          .Append(",\"total\":").Append(s.Rx + s.Tx).Append("}");
                    }
                    sb.Append("],");

                    // Categories
                    sb.Append("\"categories\":[");
                    var cats = _cats.Values.OrderByDescending(c => c.Rx + c.Tx).ToList();
                    for (int i = 0; i < cats.Count; i++)
                    {
                        var c = cats[i];
                        if (i > 0) sb.Append(",");
                        sb.Append("{\"cat\":\"").Append(EscJson(c.Category))
                          .Append("\",\"rx\":").Append(c.Rx)
                          .Append(",\"tx\":").Append(c.Tx)
                          .Append(",\"total\":").Append(c.Rx + c.Tx).Append("}");
                    }
                    sb.Append("]");
                }

                sb.Append("}");

                string tmp = _stateFile + ".tmp";
                File.WriteAllText(tmp, sb.ToString(), new UTF8Encoding(false));
                if (File.Exists(_stateFile))
                {
                    try { File.Replace(tmp, _stateFile, null); }
                    catch
                    {
                        File.Copy(tmp, _stateFile, true);
                        try { File.Delete(tmp); } catch { }
                    }
                }
                else
                {
                    File.Move(tmp, _stateFile);
                }
            }
            catch { }
        }

        private static string EscJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", " ").Replace("\t", " ");
        }

        #region Native ETW Interop (advapi32.dll)

        private static IntPtr AllocTraceProperties(out int totalSize)
        {
            int structSize = Marshal.SizeOf(typeof(EVENT_TRACE_PROPERTIES));
            int nameBytes = (SESSION_NAME.Length + 1) * 2;
            totalSize = structSize + nameBytes + 1024;
            IntPtr ptr = Marshal.AllocHGlobal(totalSize);
            for (int i = 0; i < totalSize; i++) Marshal.WriteByte(ptr, i, 0);

            var props = new EVENT_TRACE_PROPERTIES();
            props.Wnode.BufferSize = (uint)totalSize;
            props.Wnode.Flags = WNODE_FLAG_TRACED_GUID;
            props.Wnode.ClientContext = 1; // QPC
            props.BufferSize = 64; // 64 KB buffers
            props.MinimumBuffers = 8;
            props.MaximumBuffers = 64;
            props.LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
            props.FlushTimer = 1;
            props.LoggerNameOffset = (uint)structSize;

            Marshal.StructureToPtr(props, ptr, false);
            byte[] nameBuf = Encoding.Unicode.GetBytes(SESSION_NAME + "\0");
            Marshal.Copy(nameBuf, 0, IntPtr.Add(ptr, structSize), nameBuf.Length);
            return ptr;
        }

        private static void StopExistingSession()
        {
            int sz;
            IntPtr ptr = AllocTraceProperties(out sz);
            try
            {
                ControlTraceW(0, SESSION_NAME, ptr, EVENT_TRACE_CONTROL_STOP);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        private static uint StartEtwSession()
        {
            int sz;
            IntPtr ptr = AllocTraceProperties(out sz);
            try
            {
                uint res = StartTraceW(out _sessionHandle, SESSION_NAME, ptr);
                if (res != 0) return res;

                // Enable Microsoft-Windows-Kernel-Network (IPv4=0x10 | IPv6=0x20 = 0x30)
                Guid netGuid = KERNEL_NETWORK_GUID;
                uint r1 = EnableTraceEx2(_sessionHandle, ref netGuid, EVENT_CONTROL_CODE_ENABLE_PROVIDER, TRACE_LEVEL_INFORMATION, 0x30, 0, 0, IntPtr.Zero);
                if (r1 != 0) return r1;

                // Enable Microsoft-Windows-DNS-Client (all keywords)
                Guid dnsGuid = DNS_CLIENT_GUID;
                EnableTraceEx2(_sessionHandle, ref dnsGuid, EVENT_CONTROL_CODE_ENABLE_PROVIDER, TRACE_LEVEL_INFORMATION, 0xFFFFFFFFFFFFFFFFUL, 0, 0, IntPtr.Zero);

                return 0;
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        // Keep callback delegate rooted so GC never collects it while ProcessTrace runs!
        private static EventRecordCallback _eventCallbackDelegate;

        private static void OpenAndProcessTrace()
        {
            _eventCallbackDelegate = new EventRecordCallback(OnEventRecord);
            var logfile = new EVENT_TRACE_LOGFILEW();
            logfile.LoggerName = SESSION_NAME;
            logfile.ProcessTraceMode = PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD;
            logfile.EventRecordCallback = _eventCallbackDelegate;

            _traceHandle = OpenTraceW(ref logfile);
            if (_traceHandle == ulong.MaxValue || _traceHandle == 0)
            {
                throw new Exception("OpenTraceW failed with error " + Marshal.GetLastWin32Error());
            }

            ulong[] handles = new ulong[] { _traceHandle };
            ProcessTrace(handles, 1, IntPtr.Zero, IntPtr.Zero);
        }

        private static void CleanupSession()
        {
            try
            {
                if (_traceHandle != 0 && _traceHandle != ulong.MaxValue)
                {
                    CloseTrace(_traceHandle);
                    _traceHandle = 0;
                }
            }
            catch { }
            try
            {
                StopExistingSession();
                _sessionHandle = 0;
            }
            catch { }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct WNODE_HEADER
        {
            public uint BufferSize;
            public uint ProviderId;
            public ulong HistoricalContext;
            public long TimeStamp;
            public Guid Guid;
            public uint ClientContext;
            public uint Flags;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_TRACE_PROPERTIES
        {
            public WNODE_HEADER Wnode;
            public uint BufferSize;
            public uint MinimumBuffers;
            public uint MaximumBuffers;
            public uint MaximumFileSize;
            public uint LogFileMode;
            public uint FlushTimer;
            public uint EnableFlags;
            public int AgeLimit;
            public uint NumberOfBuffers;
            public uint FreeBuffers;
            public uint EventsLost;
            public uint BuffersWritten;
            public uint LogBuffersLost;
            public uint RealTimeBuffersLost;
            public IntPtr LoggerThreadId;
            public uint LogFileNameOffset;
            public uint LoggerNameOffset;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_DESCRIPTOR
        {
            public ushort Id;
            public byte Version;
            public byte Channel;
            public byte Level;
            public byte Opcode;
            public ushort Task;
            public ulong Keyword;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_HEADER
        {
            public ushort Size;
            public ushort HeaderType;
            public ushort Flags;
            public ushort EventProperty;
            public uint ThreadId;
            public uint ProcessId;
            public long TimeStamp;
            public Guid ProviderId;
            public EVENT_DESCRIPTOR EventDescriptor;
            public ulong ProcessorTime;
            public Guid ActivityId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ETW_BUFFER_CONTEXT
        {
            public byte ProcessorNumber;
            public byte Alignment;
            public ushort LoggerId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_RECORD
        {
            public EVENT_HEADER EventHeader;
            public ETW_BUFFER_CONTEXT BufferContext;
            public ushort ExtendedDataCount;
            public ushort UserDataLength;
            public IntPtr ExtendedData;
            public IntPtr UserData;
            public IntPtr UserContext;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SYSTEMTIME
        {
            public ushort Year;
            public ushort Month;
            public ushort DayOfWeek;
            public ushort Day;
            public ushort Hour;
            public ushort Minute;
            public ushort Second;
            public ushort Milliseconds;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct TIME_ZONE_INFORMATION
        {
            public int Bias;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string StandardName;
            public SYSTEMTIME StandardDate;
            public int StandardBias;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DaylightName;
            public SYSTEMTIME DaylightDate;
            public int DaylightBias;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct TRACE_LOGFILE_HEADER
        {
            public uint BufferSize;
            public uint Version;
            public uint ProviderVersion;
            public uint NumberOfProcessors;
            public long EndTime;
            public uint TimerResolution;
            public uint MaximumFileSize;
            public uint LogFileMode;
            public uint BuffersWritten;
            public Guid LogInstanceGuid;
            public IntPtr LoggerName;
            public IntPtr LogFileName;
            public TIME_ZONE_INFORMATION TimeZone;
            public long BootTime;
            public long PerfFreq;
            public long StartTime;
            public uint ReservedFlags;
            public uint BuffersLost;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_TRACE_HEADER
        {
            public ushort Size;
            public ushort FieldTypeFlags;
            public uint Version;
            public uint ThreadId;
            public uint ProcessId;
            public long TimeStamp;
            public Guid Guid;
            public uint KernelTime;
            public uint UserTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct EVENT_TRACE
        {
            public EVENT_TRACE_HEADER Header;
            public uint InstanceId;
            public uint ParentInstanceId;
            public Guid ParentGuid;
            public IntPtr MofData;
            public uint MofLength;
            public uint ClientContext;
        }

        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate void EventRecordCallback(ref EVENT_RECORD eventRecord);

        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate uint BufferCallback(IntPtr logfile);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct EVENT_TRACE_LOGFILEW
        {
            [MarshalAs(UnmanagedType.LPWStr)]
            public string LogFileName;
            [MarshalAs(UnmanagedType.LPWStr)]
            public string LoggerName;
            public long CurrentTime;
            public uint BuffersRead;
            public uint ProcessTraceMode;
            public EVENT_TRACE CurrentEvent;
            public TRACE_LOGFILE_HEADER LogfileHeader;
            public BufferCallback BufferCallback;
            public uint BufferSize;
            public uint Filled;
            public uint EventsLost;
            public EventRecordCallback EventRecordCallback;
            public uint IsKernelTrace;
            public IntPtr Context;
        }

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint StartTraceW(out ulong sessionHandle, string sessionName, IntPtr properties);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern uint ControlTraceW(ulong sessionHandle, string sessionName, IntPtr properties, uint controlCode);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern uint EnableTraceEx2(ulong traceHandle, ref Guid providerId, uint controlCode, byte level, ulong matchAnyKeyword, ulong matchAllKeyword, uint timeout, IntPtr enableParameters);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern ulong OpenTraceW(ref EVENT_TRACE_LOGFILEW logfile);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern uint ProcessTrace(ulong[] handleArray, uint handleCount, IntPtr startTime, IntPtr endTime);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern uint CloseTrace(ulong traceHandle);

        #endregion
    }
}
