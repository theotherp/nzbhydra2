### v9.7.0 (2026-12-30)

**Feature** Adding a newznab or torznab indexer whose host mistakenly ends with /api now works; the host is corrected automatically.

**Fix** Requests are no longer delayed while the client&apos;s host name is looked up.

**Fix** NFO files can now be retrieved through the external API using t=getnfo.

**Feature** Added a preset for the SearchNZB indexer.



### v9.6.0 (2026-12-21)

**Fix** Redirected NZB downloads no longer fail when the indexer&apos;s link ends with whitespace.

**Fix** API keys, passwords and other sensitive data are now also hidden in the JSON log file (which contains the data for the structured log view in the UI).

**Note** The Torbox cache mark only works for torrent results whose indexer sends an infohash or a magnet link. Many private trackers behind Jackett or Prowlarr send neither. Usenet results are not checked. See <a href="https://github.com/theotherp/nzbhydra2/issues/1136">#1136</a>

**Feature** SABnzbd and NZBGet downloaders can remove downloads sent by NZBHydra from their history once finished: always or only when successful.



### v9.5.0 (2026-12-14)

**Fix** Clicking a column header in the search results no longer removes the sort, which left results with more than one page loaded out of order. See <a href="https://github.com/theotherp/nzbhydra2/issues/1124">#1124</a>

**Fix** Downloading an NZB no longer takes seconds with a large history. See <a href="https://github.com/theotherp/nzbhydra2/issues/1133">#1133</a>

**Fix** Searching and the history and stats pages need fewer database queries.

**Feature** Torbox downloads can be assigned one of your Torbox tags, either picked when downloading or set as the downloader&apos;s default category. See <a href="https://github.com/theotherp/nzbhydra2/issues/1134">#1134</a>

**Fix** Sending a result to a downloader shows a spinner while it runs and an error icon when it fails.

**Fix** The download history no longer stays at &quot;NZB fetched&quot; when a downloader fails to add or download an NZB.

**Feature** Torrent results can be sent to Torbox. See <a href="https://github.com/theotherp/nzbhydra2/issues/1136">#1136</a>

**Feature** With a Torbox downloader enabled, torrents Torbox already has cached are marked with a lightning bolt. See <a href="https://github.com/theotherp/nzbhydra2/issues/1136">#1136</a>



### v9.4.0 (2026-11-30)

**Feature** New display option &quot;Mark groups with downloaded results&quot; marks the first result of a group if it or another result in the group was downloaded. See <a href="https://github.com/theotherp/nzbhydra2/issues/1128">#1128</a>

**Fix** API requests for later pages with &quot;indexers=&quot; continued the search of the indexer searched last instead of the requested one. See <a href="https://github.com/theotherp/nzbhydra2/issues/1129">#1129</a>

**Feature** Downloaders have an optional external URL which the downloader icon in the footer links to, e.g. when NZBHydra reaches the downloader via an internal docker host name. See <a href="https://github.com/theotherp/nzbhydra2/issues/1126">#1126</a>

**Fix** The notification about expiring indexer VIP access was sent every hour instead of once. To reset it, either remove the expiry date from the indexer(s) once and save and restore it, or delete the notification type in the notification config.

**Feature** The indexer status page can be sorted by any column. By default indexers needing attention are listed first.

**Feature** New display option &quot;Show languages&quot; shows and filters audio and subtitle languages provided by indexers. See <a href="https://github.com/theotherp/nzbhydra2/issues/1131">#1131</a>

**Note** &quot;Languages to keep&quot; now matches language codes like &quot;en&quot; as well as names.



### v9.3.4 (2026-11-24)

**Fix** The first category (Anime by default) was missing from an indexer&apos;s category selection.

**Fix** Caps check no longer reports &quot;incomplete&quot; when an indexer replies &quot;Unknown function&quot; for a search type it doesn&apos;t support (like aninzb.moe).

**Fix** Leaving a list field (like indexer groups) with text you never confirmed with Enter now shows a warning that it wasn&apos;t added.

**Fix** On phones, list fields like indexer groups now show an Enter key, so typed values can be added.



### v9.3.3 (2026-11-19)

**Fix** Results from NZBKing and Binsearch are now recognized as duplicates of the same release from other indexers. NZBKing only shows rounded sizes and both only show the age in days, which kept them apart, so a NZBKing result could lead a title group instead of the result from the indexer with the higher priority.

**Note** The wrappers now starts Java with -XX:-UseBASE64Intrinsics, which protects against the Java4Shell vulnerability (CVE-2026-114938) on CPUs with AVX-512 even before your Java is updated. This concerns the generic release that runs with your own Java installation, not the Linux and Windows executables. Please update Java as soon as possible.

**Fix** While we're at it, fixed several problems of the Windows wrappers (NZBHydra2.exe and NZBHydra2 Console.exe)

**Fix** The recent searches dropdown now opens quickly even with a long search history.



### v9.3.2 (2026-11-17)

**Fix** Do you sometimes look in the changelog of a game or app and it just says "Multiple improvements in stability and bug fixes" and you think, "Give me details!"? Well, this is one of those.

**Fix** Unexpected API errors are now answered in JSON when the calling tool asked for JSON output. A details request with an invalid ID gets a proper &quot;invalid ID&quot; error.

**Fix** If you use a Torbox indexer, NZBHydra2 no longer keeps two extra threads running for every config save that followed a Torbox search.

**Fix** When a server stopped sending in the middle of a response, NZBHydra2 now reports the timeout or dropped connection instead of a confusing parsing error.

**Fix** An error in NZBHydra2&apos;s own handling of search results no longer disables the indexer. A search response that could not be read no longer counts twice against the indexer&apos;s API limit.

**Fix** Configuring Sonarr 5 under External tools no longer fails with &quot;unsupported Sonarr version&quot;. Future major versions of Sonarr and Radarr are no longer rejected either.



### v9.3.1 (2026-11-11)

**Fix** TorBox: The download queue and status no longer fail to load when TorBox doesn&apos;t send some values for older downloads.

**Fix** TorBox: Expired downloads are shown as finished instead of staying in the downloader queue forever.

**Fix** &quot;Send selected to downloader&quot; now works when the downloader&apos;s categories can&apos;t be loaded but a default category is configured, e.g. when SABnzbd is set up with its add-only NZB key. See <a href="https://github.com/theotherp/nzbhydra2/issues/1121">#1121</a>

**Fix** API searches no longer fail with a database error when a program like AIOStreams requests several pages of the same search at once.



### v9.3.0 (2026-11-08)

**Fix** A search link that has a query but no indexers (e.g. <code>?query=mp3&amp;category=All</code>) now runs the search with the category&apos;s preselected indexers instead of only filling in the form.

**Fix** When NZBs are proxied, the indexer&apos;s X-DNZB-* headers (e.g. X-DNZB-Failure) are now passed on to the downloader. This makes SABnzbd&apos;s &quot;Use alternative NZB when download fails&quot; and NZBGet&apos;s FailureLink extension work with NZBHydra2.

**Feature** Already downloaded search results are now marked with a green checkmark in place of the downloader icons instead of a &quot;Downloaded&quot; badge, so the row no longer gets taller. Hover over the checkmark to show the downloader icons and send the result again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1115">#1115</a>



### v9.2.0 (2026-10-28)

**Note** Updated the list of certificate authorities NZBHydra2 trusts for HTTPS connections. It no longer trusts the roots affected by the eMudhra key compromise (see https://openjdk.org/emudhra) and some expired ones, and it now knows newer roots, e.g. by Amazon, Google and Let&apos;s Encrypt. If an indexer stops working because of an SSL error you can put its certificate in the &quot;certificates&quot; folder in your data folder.

**Fix** Search results without a size, grabs/seeders or age are sorted to the bottom again, whichever direction you sort that column in. See <a href="https://github.com/theotherp/nzbhydra2/issues/1113">#1113</a>

**Fix** Download links of torrent results returned as JSON now work for magnet links. They used to point to the NZB download, which can&apos;t handle magnets.

**Fix** Torrent results returned as JSON retain their infohash, seeder counts and other attributes, so API clients can identify and filter them correctly.

**Fix** A custom icon configured for a downloader is shown again on the search results&apos; send buttons. Icons are now taken from Font Awesome 5; the downloader config links to its free icon collection.

**Fix** Searches no longer fail with &quot;Numeric value out of range&quot; once the database has stored more than about two billion search result entries over its lifetime. Probably not something that would ever happen to you but who knows, I've learned not to underestimate how many indexers some of you have configured or how many searches you do. See <a href="https://github.com/theotherp/nzbhydra2/issues/1111">#1111</a>

**Fix** An indexer&apos;s results could be lost, and the indexer temporarily disabled, when it returned the same result twice in one response or when the config was saved while a search was running. See <a href="https://github.com/theotherp/nzbhydra2/issues/1112">#1112</a>

**Fix** Changing the search results page after scrolling down now takes you back to the top of the new page instead of leaving you at its bottom. See <a href="https://github.com/theotherp/nzbhydra2/issues/1110">#1110</a>

**Feature** With many result pages the page links below the results show more pages on wide screens and a &quot;Jump to page&quot; selection takes you directly to any page. See <a href="https://github.com/theotherp/nzbhydra2/issues/1110">#1110</a>

**Fix** The last search result on a page is no longer partly hidden behind the downloader status bar at the bottom. See <a href="https://github.com/theotherp/nzbhydra2/issues/1114">#1114</a>

**Fix** With access restricted, users who aren&apos;t logged in could still receive the downloader status, search progress and notifications. They now only go to users allowed to search (downloader status, search progress) or to admins (notifications). The login page also no longer shows the downloader status or any other footer.

**Fix** Fixed multiple security issues related to authentication and credentials. I try to fix these where I find them but I still recommend that if you expose NZBHydra to the internet you should leave the first barrier of entry to the reverse proxy.

**Fix** Searches could take very long with a large download history because checking which results you already downloaded scanned the whole history. That check is fast again.

**Fix** When duplicates are collapsed, the result from the indexer with the highest priority is shown again, regardless of how the results are sorted.

**Fix** Search and download history and stats are no longer deleted every hour when the database still contains an entry from before v5. See <a href="https://github.com/theotherp/nzbhydra2/issues/873">#873</a> and <a href="https://github.com/theotherp/nzbhydra2/issues/915">#915</a>.

**Fix** The history cleanup now picks old entries by their time. Recent history that was created before this release is no longer deleted on the first cleanup either. Setting only &quot;Keep stats for&quot; no longer breaks the cleanup. See <a href="https://github.com/theotherp/nzbhydra2/issues/873">#873</a>

**Fix** Torrent results sent to Torbox as files are accepted again. They were uploaded with the extension .nzb. Thanks to aethernet404

**Fix** Indexers only enabled for API searches are no longer shown and selected in the indexer selection of the search page. They were skipped by those searches anyway.



### v9.1.1 (2026-09-30)

**Fix** Results returned via the API keep the same GUID and download link when the same search is repeated. Since v9.0.0 they changed with every search, so NZBGet RSS feeds downloaded known results again and Sonarr/Radarr couldn&apos;t recognize releases they had already seen. Sorry, that was a big oversight - fittingly, this fix ships as 9.1.1.



### v9.1.0 (2026-09-29)

**Feature** The Category and Details columns of the search results can now be hidden in the Display menu. Hiding a column also hides its filter in the Refine sidebar. Your choice is remembered.

**Feature** When the movie quality indicator is enabled, the quality rating now has its own column left of the title. You can sort by it (unrated results always come last) and filter by a minimum and maximum rating in the Refine sidebar.

**Feature** The quick filters that used to be built in (CAM / TS, WEB, 1080p, x265 and so on) are now regular quick filters in Config &gt; Searching, so you can change or delete them. Your existing quick filters are kept and listed after them. Put a group name in front of a filter&apos;s name, like Resolution:1080p=1080p, to show results matching any of the selected filters in that group. The search results sort quick filters by group, with ungrouped ones last.

**Feature** List settings in the config (quick filters, forbidden words, user agents and so on) can be edited in place: click an entry, change it and press Enter. Escape cancels.

**Feature** The browser tab now names the page you are on, e.g. &quot;NZBHydra 2 - Config - Searching&quot;, &quot;NZBHydra 2 - History - Downloads&quot; or &quot;NZBHydra 2 - Search - your query&quot;, instead of always &quot;NZBHydra 2&quot;.

**Feature** New setting &quot;Show indexer groups in separate section&quot; in Config &gt; Main &gt; UI. When indexer groups are configured, the search page shows a button for each group to the right of the indexer selection, so you can select a group with one click instead of going through the selection menu. The button of the currently selected group is highlighted.

**Feature** Due to popular demand: The indexer statuses view in the search results is back. It starts collapsed, remembers whether you expanded it, and can be hidden in the Display menu. While it is hidden, the number of failed indexers is still shown next to the result count. Users who may not see the indexer selection don&apos;t see it either.

**Feature** Display options and similar choices (search results display and sorting, the stats selection, &quot;Advanced settings&quot; in the config, the open search options, the history filter column and the log view toggles) are now saved on the server for each user instead of in the browser. They follow you to other browsers and machines and no longer get lost when the browser clears its data. Without login all browsers share one set. Your current choices are taken over the first time you open a page after the update.

**Feature** Search results can be shown on pages instead of one long list. Set &quot;Results per page&quot; in Config &gt; Main &gt; UI (advanced). A page never splits a group of results, and expanding a group makes its page longer. Your selection is kept when you switch pages; select all, deselect all and invert apply to the page you&apos;re looking at.

**Feature** A search in the web UI now shows everything the indexers returned for it instead of only the first 100 results; each indexer is queried once. &quot;Load 1000 more&quot; loads more, and its small menu offers larger amounts like &quot;Load 5000 more&quot; depending on how many results are still available. If fewer results arrive than you asked for, you&apos;re told how many were loaded. The settings &quot;Results fetched per request&quot; and &quot;Display all retrieved results&quot; are gone.

**Fix** The indexer statuses page is much more compact on phones: each indexer shows its name and a colored state badge on one line and hides empty fields. The state badge also makes problem indexers easier to spot on desktop.

**Fix** The search history is much more compact on phones: each search shows its query first, category and time on one line with the Details and Repeat buttons, and its parameters below. About five searches now fit on a screen instead of two.

**Fix** The download history is much more compact on phones: each download shows its title with the NZB button first, then its result, indexer, time and age on one line.

**Fix** Windows: &quot;Open web UI&quot; and &quot;Restart&quot; in the tray icon menu work more than once. See <a href="https://github.com/theotherp/nzbhydra2/issues/953">#953</a>

**Fix** Saving the config no longer undoes changes stored in the meantime, like a user&apos;s theme choice or a dismissed notice, when the config page had been open for a while.

**Fix** Downloading the selected results as a ZIP file works again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1104">#1104</a>

**Fix** Selected results are sent to the downloader in the order you selected them again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1106">#1106</a>

**Fix** Searches with a minimum age find older results again when there are many newer ones, e.g. 1080p releases between 7 and 10 days old. Most indexers can&apos;t leave out recent results themselves, so NZBHydra used to load them page by page and gave up before reaching the older ones. It now jumps ahead to them with a few extra requests. See <a href="https://github.com/theotherp/nzbhydra2/issues/1105">#1105</a>

**Fix** Reloading the search page or opening a search link runs the same search again. The category&apos;s minimum and maximum size were added to it even though the original search had none. They are still filled in when you open the empty search page or change the category.

**Fix** Lifting an access restriction (e.g. no longer restricting search) now takes effect right away. Before, users who weren&apos;t logged in kept being asked to log in until NZBHydra was restarted.



### v9.0.6 (2026-09-26)

**Fix** The search progress dialog now counts indexer queries instead of claiming more indexers were searched than selected. One indexer may be queried several times to load more results.

**Fix** When no loaded result passed your filters (e.g. a minimum age on a broad query) the search page now says so and lists the rejection reasons instead of showing &quot;invalid paging cursor&quot;.

**Fix** &quot;Load all&quot; stops at a number of results that depends on the XMX value (about 10,000 for 256MB, 40,000 for 1024MB). Loading more could run Hydra out of memory and break its database until a restart.

**Fix** On Windows the wrapper ignored the XMX, logGc and custom VM options values from the main config and always started Hydra with 256MB. Requires a new wrapper, sorry for the second update in a row.

**Fix** A running search, including &quot;Load all&quot;, is stopped on the server when you start a new search, cancel it, leave the search page or close the browser tab. Before, it kept loading results in the background.

**Fix** Repeating an older recent search or an entry on the search history page did nothing. This affected searches made before 9.0.0 and searches whose indexers have since been disabled or removed. They now run with your preselected indexers. See <a href="https://github.com/theotherp/nzbhydra2/issues/1101">#1101</a>

**Fix** The Linux executables of 9.0.0 to 9.0.5 needed glibc 2.34 or newer and didn&apos;t start on older systems like Debian 11 or Ubuntu 20.04. They now run on glibc 2.28 or newer (e.g. Debian 10, Ubuntu 20.04, RHEL 8).



### v9.0.5 (2026-09-24)

**Fix** After a restart or update you now stay logged in if &quot;Remember users&quot; is enabled. Previously every restart logged you out. See <a href="https://github.com/theotherp/nzbhydra2/issues/1099">#1099</a>

**Fix** After a restart or update the page now reloads when NZBHydra is back, even if you need to log in again. Previously it could wait on &quot;Restarting NZBHydra2&quot; forever. See <a href="https://github.com/theotherp/nzbhydra2/issues/1099">#1099</a>

**Fix** Testing a downloader connection no longer fails with an API key error when the saved API key, username or password were left at &quot;Value unchanged&quot;. See <a href="https://github.com/theotherp/nzbhydra2/issues/1098">#1098</a>

**Fix** Backups now store passwords and API keys obfuscated, like the main config file. Backups made by older versions can still be restored.

**Fix** The Emby API key is no longer sent to the browser of users who are not admins.

**Fix** Saving the config after deleting, adding and renaming users, indexers or downloaders in one go could give one of them the saved password or API key of another. Each one now keeps its own. Testing the connection or checking the capabilities of an indexer or downloader you just renamed also uses its own saved credentials, and asks you to enter them again instead of sending a placeholder if they can&apos;t be found.

**Fix** Search field is autofocused again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1097">#1097</a>

**Fix** Updating to v9 no longer fails with a database migration error when the download history contains downloads from indexers that were deleted. The downloads are kept. Installations where the update already failed are repaired on the next start. See <a href="https://github.com/theotherp/nzbhydra2/issues/1096">#1096</a>

**Fix** Requesting the caps as JSON (with &quot;o=json&quot;) no longer fails with error 900 in the native builds. See <a href="https://github.com/theotherp/nzbhydra2/issues/1094">#1094</a>

**Fix** Some potentially sensitive values are revoked when generating debug infos.

**Fix** The Emby API key is now stored obfuscated in the config file, like the other API keys.



### v9.0.4 (2026-09-22)

**Fix** Saving the config could fail with &quot;...was submitted as ***UNCHANGED*** but no stored value could be found to keep&quot; for indexers, downloaders or logins you never touched. This happened when an older version had saved that placeholder literally instead of the real API key/username/password (which also made searches on the affected indexer fail without explanation). Such a broken value is now detected and cleared automatically when the config is loaded, the affected indexer is marked incomplete so it's skipped until fixed, and you can simply enter the correct value again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1091">#1091</a>

**Fix** Logging in with form based authentication no longer shows &quot;Login failed!&quot; although the login actually worked and reloading the page showed you logged in. This affected instances reached through a reverse proxy that doesn&apos;t pass on the original protocol, where the browser refused to follow the redirect the login answered with. See <a href="https://github.com/theotherp/nzbhydra2/issues/1090">#1090</a>

**Fix** Highlight search results on hover.



### v9.0.3 (2026-09-21)

**Fix** Restore quality indicators.

**Fix** Show NFOs properly.

**Fix** Show search and download history in cards on mobile.

**Fix** Scrolling in the search results now keep the previous top / bottom row(s) visible instead of skipping roughly three rows. See <a href="https://github.com/theotherp/nzbhydra2/issues/1088">#1088</a>

**Fix** Opening a search result's details page crashed with an internal error when the indexer didn't provide a details URL for it. It now falls back to the download link, or shows a proper error if neither is available. See <a href="https://github.com/theotherp/nzbhydra2/issues/1087">#1087</a>

**Fix** Indexer rate-limit responses no longer fill the log with HTML error pages and stack traces.

**Fix** Form based login would show a failure message even though the login actually succeeded. See <a href="https://github.com/theotherp/nzbhydra2/issues/1090">#1090</a>

**Fix** Repeating a search would return stale results. See <a href="https://github.com/theotherp/nzbhydra2/issues/1089">#1089</a>

**Fix** Uploading debug infos actually succeeded but an error message was shown.

**Fix** Make newly configured quick filters available in the next search without browser reload. See <a href="https://github.com/theotherp/nzbhydra2/issues/1089">#1089</a>

**Fix** Indexer results with multiple languages or subtitle languages sent as several attributes would be reported with only one. See <a href="https://github.com/theotherp/nzbhydra2/issues/888">#888</a>



### v9.0.2 (2026-09-20)

**Fix** Restore downloader category selection popup when sending results to the downloader by clicking the row action button. See <a href="https://github.com/theotherp/nzbhydra2/issues/1085">#1085</a>

**Fix** With form based login the welcome screen was shown on every login page. The UI asks the server whether the welcome was already shown, and that request was answered with the login page itself instead of with the setting, which the UI read as a no.

**Fix** Requests the UI makes in the background are now answered with a proper error when your session is gone or you are not logged in, instead of with the login page. This affects form based login; OIDC already worked that way.

**Fix** With OIDC logins Hydra only recognized the logged in user when the username was taken from the claim &quot;preferred_username&quot;. If you configured another claim (e.g. &quot;email&quot;) you were logged in but treated as an unknown user, which with restricted search sent you back to the login page.

**Fix** Logging out reported &quot;Logout failed!&quot; and kept you on the page although you had been logged out. It happened whenever the login page was the only thing you were allowed to see afterwards.

**Feature** Clicking a search result's cover now opens it in a bigger view.

**Fix** The button to download selected results as ZIP was never shown because it checked a setting that never existed on the server. It is back, available when your downloads are set to go through Hydra (not direct links), and can be hidden again through the display options.

**Feature** The display option &quot;Hide downloaded results&quot; is back and now shows how many results it currently affects, e.g. &quot;Hide downloaded results (3)&quot;. Enabling it also hides results you already downloaded in an earlier session, not just ones downloaded during the current search. The &quot;Downloaded&quot; label on a result now shows for those earlier downloads too.

**Fix** &quot;Send selected to black hole&quot; and &quot;Copy selected links&quot; could be clicked with nothing selected and only complained afterwards. They are now disabled until you select at least one result, like the other bulk actions.

**Fix** Fix newznab API endpoint being unable to parse search result GUID. See <a href="https://github.com/theotherp/nzbhydra2/issues/1087">#1087</a>



### v9.0.1 (2026-09-18)

**Feature** New display option &quot;Group same titles&quot; in the search results. Results with the same title were always put into one group; you can now switch that off and see every result in its own row. Duplicates of the same release are still grouped, they have their own option.

**Fix** &quot;Group torrent and Usenet results&quot; was ignored for results grouped by season/episode, so with the option off a torrent and a Usenet result could still end up in the same group. It now applies to every kind of grouping.

**Feature** The option &quot;Expand groups by default&quot; is back. With it on, groups start expanded, also those of results loaded later; expanding or collapsing a single group still overrules it.



### v9.0.0 BETA (2026-09-17)

**Feature** Complete rewrite of the UI.

**Feature** Results from indexers that use language variants of the standard newznab categories (e.g. 2140 for German HD movies on treasure-maps) are now mapped to the matching category (Movies HD instead of just Movies) without adding those numbers to the categories config. For Hydra to include those categories when querying the indexer you still need to add the numbers to the categories config.

**Feature** New external API under /externalapi/v1 for scripts and dashboards: statistics, search, download and notification history, the current log file and creating or downloading backups. It only needs your API key (header X-Api-Key or the apikey parameter), no session and no CSRF token, so it is the replacement if the CSRF change broke a tool of yours. Browse it in the built-in API documentation at &lt;your Hydra URL&gt;/swagger-ui/index.html and pick the &quot;externalapi&quot; entry; see docs/external-api.md in the repository.

**Feature** The downloader status bar at the bottom of the page now shows the free disk space reported by SABnzbd or NZBGet (e.g. 955 GB free). If the downloader reports different values for the folder of finished downloads and the folder of downloads in progress the smaller one is shown and the tooltip lists both. A warning icon appears when what is left to download in the queue is larger than the free space. See <a href="https://github.com/theotherp/nzbhydra2/issues/1060">#1060</a>.

**Feature** Custom mappings moved out of the Searching settings into their own &quot;Custom Mappings&quot; config tab. A mapping can now be given a name, switched off without deleting it, and moved up or down. The order matters, because mappings are applied from top to bottom and a mapping that matches the whole string stops the rest. The example you test with is now several lines, is saved with the mapping, and testing shows for every line both what that one mapping does and what your whole list of mappings does to it. See <a href="https://github.com/theotherp/nzbhydra2/issues/902">#902</a>.

**Feature** Some indexers (e.g. NZBGeek) put several languages into one language attribute like &quot;English - Japanese&quot;, which Sonarr and Radarr read as a single unknown language. Hydra now returns one language attribute per language in API results, and the &quot;Languages to keep&quot; filter keeps a result if any of its languages is wanted. See <a href="https://github.com/theotherp/nzbhydra2/issues/888">#888</a>.

**Fix** The &quot;Create heap dump&quot; button in the bug report section did nothing on the regular (native) builds, which is what nearly all installations run. Hydra now creates the heap dump itself and offers it as a download.

**Fix** Downloads that a logged-in user sent to the downloader were shown in the history with source &quot;API&quot; and that user's name, because the downloader fetched them through the API link. They are now recorded as internal, and existing history entries are corrected on the first start after the update; &quot;API&quot; is only used for downloads of results that came from an API call.

**Note** Custom query and title mappings are now applied from top to bottom, and nothing is applied after the first mapping that matched the whole string was applied. Before, if two mappings that match the whole string matched, an error was logged and none of them was used.

**Fix** A custom mapping for search titles was also applied to result titles (and one for result titles to searches) whenever another mapping of the other kind existed. Each kind is now only applied where it belongs.

**Feature** Send user agent NZBHydra2 when sending results to the downloader.

**Feature** Duplicates are now detected when results arrive from an indexer instead of for all results every time more are loaded. This should speed up searches with many results.

**Fix** Old backups were never deleted on systems where the filesystem does not report a file creation time (e.g. Synology/Btrfs, some NFS or SMB setups), regardless of the configured retention. See <a href="https://github.com/theotherp/nzbhydra2/issues/1070">#1070</a>

**Fix** Search results could end up in the wrong category when two indexers use the same newznab category number for different things (e.g. 4050 for ebooks on one and PC software on another). Which category won depended on which indexer answered first. Changes to the categories config were also not applied to results until a restart.

**Fix** The database file no longer grows to many times the size of the data it contains. Some users reported files of dozens of gigabytes; the cause was found and fixed. See <a href="https://github.com/theotherp/nzbhydra2/issues/1002">#1002</a> and <a href="https://github.com/theotherp/nzbhydra2/issues/976">#976</a>.

**Note** The database library H2 was updated from 2.1 to 2.4. On the first start after the update the existing database is migrated once. This happens automatically, needs nothing installed and may take a few minutes for large databases. The old file is kept as nzbhydra.mv.db.old.bak.&lt;timestamp&gt; for 14 days.

**Note** During the migration the cached search results are discarded (downloads, history and stats are kept). If Sonarr, Radarr etc. made a search shortly before the update they may need to search again before they can download.

**Note** If you run Hydra in docker make sure the container is stopped gracefully (e.g. stop_grace_period: 120s). Killing the process does not corrupt the database but skips the cleanup of the database file on shutdown, so the file stays larger than necessary.

**Feature** Admins running Hydra in docker get a one-time notice after startup about giving the container time to shut down, so the database file is compacted.

**Note** CSRF protection is now actually enforced. It was silently switched off in every release so far because the check depended on a value that was never set. The setting &quot;Use CSRF protection&quot; has been on by default the whole time, so for most installations this changes on the next restart. The web interface handles it on its own, so nothing changes when you use Hydra in a browser.

**Note** If you have scripts or tools that call /internalapi (which you shouldn't) with POST, PUT or DELETE using basic auth or a session, they now need to send the header X-XSRF-TOKEN with the value of the HYDRA-XSRF-TOKEN cookie. The API that Sonarr, Radarr and NZB clients use (/api, /torznab/api, /rss and the apikey download links) is not affected and needs no change. If that is not an option you can turn off &quot;Use CSRF protection&quot; in the main config.

**Fix** Configuring Sonarr, Radarr, Lidarr or Readarr no longer deletes and recreates the NZBHydra indexer entries. Entries with the same name are updated in place, so what you set on them in the tool itself, like tags or the download client, is kept. Only entries that no longer correspond to anything in Hydra are removed. See <a href="https://github.com/theotherp/nzbhydra2/issues/1078">#1078</a>.

**Fix** Book searches from API tools like Readarr found nothing with the default setting &quot;Generate queries&quot; set to INTERNAL, because no usenet indexer supports book searches natively and only searches from the web interface got a generated query. The API capabilities now only advertise book search when it can actually be served, and the help of the setting explains what it depends on. See <a href="https://github.com/theotherp/nzbhydra2/issues/1083">#1083</a>.

**Fix** Searches with excluded words (e.g. "--word") were executed again for every page instead of using the cached results.

**Fix** An unexpected error in an indexer could cause a search to run forever.

**Fix** Search results without any date could cause a search to fail.

**Fix** Shortcutting a search was ignored when it happened between two indexer requests.

**Fix** Indexer search results were written to the database again every time more results were loaded.

**Fix** Upload debug infos to tmpfiles.org if upload is selected.

**Note** For API searches a result that was already returned is no longer replaced by a duplicate found later. Pages stay consistent when loading more results.

**Note** I've used AI (Claude) to help me with a lot of this stuff. Without it there wouldn't be a new UI because, let's face it, I'm no designer. The database thing has been troubling me for years and I never found a solution before.

**Note** Thanks to Treasure Maps for their donation which made all this possible.

**Note** With this many changes there always will be bugs - please report them on Github and provide debug infos.

**Note** If you've made it this far - thanks for reading :-)



### v8.9.0 (2026-07-09)

**Feature** Added support for authentication via OIDC (e.g. authentik, keycloak).

**Fix** Switch scenenzbs.com to treasure-maps.com.

**Fix** Ignore extension-prefixed NZBGet config entries when loading categories. See <a href="https://github.com/theotherp/nzbhydra2/issues/1066">#1066</a>



### v8.8.5 (2026-06-29)

**Fix** Load from sabnzbd entries from history (not archive) when updating result status. See <a href="https://github.com/theotherp/nzbhydra2/issues/1064">#1064</a>



### v8.8.4 (2026-06-19)

**Fix** Fix Load more



### v8.8.3 (2026-06-07)

**Feature** Include version in user agent.

**Feature** Show min/max size/age in the saved searches view.

**Note** Made redirect the default for scenenzbs.



### v8.8.2 (2026-06-06)

**Feature** Removed animetosho and added ameNZB and BlurayNZB. See <a href="https://github.com/theotherp/nzbhydra2/issues/1059">#1059</a>

**Feature** Made redirect the default for some more indexers

**Fix** Added min/max size/age to saved searches. You will need to save new searches, the values were never stored for old saved searches.



### v8.8.1 (2026-05-02)

**Fix** Fix bug in image cache causing high CPU usage



### v8.8.0 (2026-04-24)

**Feature** Again I've made the mistake of thinking that my workflow is the norm. I never change the indexers for a search (and still don't really see a reason to do so) but I understand that some of you do this often enough that one extra click compared to before was enough to generate the most feedback I've ever had on a change (for better or worse). I've added an option to switch back to the old indexer selection type with checkboxes.<br>
That said, it would help if, with any feedback, you would describe *why* you don't like something because otherwise it's hard for me to find a solution that works for everybody.

**Feature** Allow linebreaks in the changelog for long-ass entries like the above.

**Feature** Add dark theme for people with dyschromatopsia. See <a href="https://github.com/theotherp/nzbhydra2/issues/1057">#1057</a>

**Fix** TV autocomplete no longer repeatedly treats missing TVMaze results for NZB-style titles as errors, reducing log spam and unnecessary lookups. See <a href="https://github.com/theotherp/nzbhydra2/issues/1058">#1058</a>

**Fix** Ensure first autocomplete entry in search is preselected (regardless of mouse position).



### v8.7.2 (2026-04-20)

**Fix** Changing an indexer's configured download limit now takes effect immediately for search selection. See <a href="https://github.com/theotherp/nzbhydra2/issues/1055">#1055</a>



### v8.7.1 (2026-04-19)

**Fix** Season and episode for TV queries were ignored / lost when searching in the UI



### v8.7.0 (2026-04-19)

**Feature** You can now assign an indexer to one or more groups. These groups will be shown in the indexer dropdown and change the selection to the indexer(s) in that group.

**Fix** Fix history timestamps and the in-app log viewer showing the wrong DST offset in some time zones by using more complete timezone data in the frontend. See <a href="https://github.com/theotherp/nzbhydra2/issues/1051">#1051</a>

**Fix** Fix new search UI when indexer selection box is hidden.



### v8.6.0 (2026-04-18)

**Feature** After some feedback from a user that the mobile view could be improved I restructured the search form and cleaned up the results (a bit).

**Fix** Adding a magnet link to torbox works again. Thanks to Juice805. See <a href="https://github.com/theotherp/nzbhydra2/issues/1049">#1049</a>

**Fix** Do more to prevent duplicate names in ZIPs.



### v8.5.4 (2026-04-08)

**Fix** Connection check will work for an indexer that only supports movies or TV shows.

**Fix** History timestamps and the in-app log viewer no longer show times one hour early in some time zones. See <a href="https://github.com/theotherp/nzbhydra2/issues/1051">#1051</a>

**Fix** Creating a ZIP with NZBs whose titles contain non-ASCII Unicode characters (e.g. ⭐️ or accented letters) no longer fails with an error. See <a href="https://github.com/theotherp/nzbhydra2/issues/1052">#1052</a>



### v8.5.3 (2026-03-25)

**Fix** When triggering a caps check or connection check from the UI the API key (and username/password) would be sent as placeholder value instead of the actual configured value.

**Feature** Added a button in the Bugreport / Debug section to temporarily disable sensitive data masking in the log. Useful for debugging connection issues where API keys etc. need to be visible. Resets on restart.



### v8.5.2 (2026-03-12)

**Fix** "Load more" would not always work or only after many clicks. Now each click should load the expected next 100 results.

**Note** I've had to disable Binsearch for now. The page format changed and I've been unable to parse the output. Looks like it take quite some work. You can leave it enabled, it will just not be shown for searches.



### v8.5.1 (2026-02-15)

**Fix** Stupid bug in prowlarr indexer tracking.

**Fix** Show downloaded indicator for results when downloaded and not for the next time they're displayed.



### v8.5.0 (2026-02-12)

**Feature** Added a guided tour. It highlights the most important search features and how results are presented. You can hide the tour or explicitly disable it in the config. Hydra will persist the tour state per user, i.e. every user can complete or ignore it on their own. This was a pain to implement but hopefully it will help users find features like ID based searching and categories which I always considered obvious. Feel free to tell me what else should be included in the tour and if it actually helps or is just a nuisance.

**Feature** Allow saving searches from the results view and re-running them from the new Saved searches tab. See <a href="https://github.com/theotherp/nzbhydra2/issues/709">#709</a>

**Fix** When creating a ZIP file with results with the same title create unique file names for them instead of overwriting older ones.

**Fix** Write magnet links with UTF-8 encoding when saving torrents to the black hole folder to avoid garbled non-ASCII titles. See <a href="https://github.com/theotherp/nzbhydra2/issues/904">#904</a>

**Fix** Track indexers imported from Prowlarr by their ID. That means that you can rename them in NZBHydra after the import and they will not be added again with their original name.



### v8.4.1 (2026-02-01)

**Fix** Fix several path traversal vulnerabilities.

**Fix** Use custom page size parameter (limit) for Newznab indexers instead of the hardcoded value of 1000.

**Fix** Releases were incorrectly shown as BETA in the updates view.

**Fix** Hopefully fix NullPointerException when loading Torbox downloads.

**Fix** SSL keystore password is no longer required. See <a href="https://github.com/theotherp/nzbhydra2/issues/1036">#1036</a>

**Fix** Prevent startup if the data folder has less than 500 MB free space to ensure the database can be written. See <a href="https://github.com/theotherp/nzbhydra2/issues/850">#850</a>



### v8.4.0 (2026-01-31)

**Feature** Option to overwrite result category N/A with the category of the search

**Fix** Truncate notification body to 255 characters before saving to database to prevent DataIntegrityViolationException causing massive log files. See <a href="https://github.com/theotherp/nzbhydra2/issues/1040">#1040</a>

**Fix** If a custom page size parameter (limit) is configured for a newznab indexer use that one instead of the hardcoded 1000.



### v8.3.0 (2026-01-16)

**Feature** Added an option to show a quality indicator for movie releases. This helps identify release quality at a glance without needing to understand terms like HC, TS or DV. You can enable it in the searching section. The parser is adapted from Radarr. To comply with their GPL license, NZBHydra is now GPL as well. This doesn't change anything for you as a user.



### v8.2.3 (2026-01-15)

**Fix** Make filter icons and sort indicators visible in bright theme :-)

**Fix** Send content to sabnzbd in correct format. See <a href="https://github.com/theotherp/nzbhydra2/issues/1037">#1037</a>



### v8.2.2 (2026-01-11)

**Fix** Fix attribute whitelist not matching multi-value attributes (e.g., subs with values like "English - French - German"). See <a href="https://github.com/theotherp/nzbhydra2/issues/983">#983</a>



### v8.2.1 (2026-01-06)

**Fix** Fix reading prowlarr config. I've extended the tests to ensure this kind of bug doesn't happen again (the one which only appears with the released binaries, not when developing). See <a href="https://github.com/theotherp/nzbhydra2/issues/1035">#1035</a>



### v8.2.0 (2026-01-05)

**Feature** Add attribute whitelist filtering for indexers. Allows filtering search results by newznab attributes (e.g., subtitles). Configure per-indexer with optional category restrictions. See <a href="https://github.com/theotherp/nzbhydra2/issues/983">#983</a>

**Feature** Option to import prowlarr indexers. They will be added as separate entries with a (Prowlarr) suffix. This different than using the external tool configuration as the prowlarr indexers will be searched via prowlarr, i.e. when you search them in hydra it will call prowlarr which then calls the indexers. See <a href="https://github.com/theotherp/nzbhydra2/issues/922">#922</a>

**Feature** Option to ignore load limiting for targeted API searches. See <a href="https://github.com/theotherp/nzbhydra2/issues/909">#909</a>

**Fix** Correctly preselect quickfilter buttons. See <a href="https://github.com/theotherp/nzbhydra2/issues/1033">#1033</a>

**Fix** Remove obsolete reddit references. See <a href="https://github.com/theotherp/nzbhydra2/issues/1028">#1028</a>

**Fix** Indexer stats now correctly count all searches an indexer participated in, not just those where it returned results. See <a href="https://github.com/theotherp/nzbhydra2/issues/1031">#1031</a>

**Fix** Fix NPE when parsing Torznab responses with empty response element (e.g., from Bitmagnet). See <a href="https://github.com/theotherp/nzbhydra2/issues/1030">#1030</a>

**Fix** Link to comments when available instead of details page. See <a href="https://github.com/theotherp/nzbhydra2/issues/1027">#1027</a>

**Note** Happy new year!



### v8.1.2 (2025-12-04)

**Fix** Fix some more memory leaks in the frontend. See <a href="https://github.com/theotherp/nzbhydra2/issues/982">#982</a>

**Fix** Trying to get wtfnzb to work. Apparently they have been able to make their API even worse - searches will only return results if the query is a direct substring of the title, meaning "tv show" will not return "tv.show" results. So now I replace spaces with dots, FFS.



### v8.1.1 (2025-12-02)

**Fix** Scheduled restart didn't work (due to some complicated logic that causes installed instances behaving differently than on my developer system).

**Fix** Changelog entries were not prefixed with "Feature" or "Fix" lately.

**Fix** Prevent excessive CPU usage caused by loop searching Binsearch. See <a href="https://github.com/theotherp/nzbhydra2/issues/1026">#1026</a>

**Fix** Searching wtfnzb without a query didn't work.



### v8.1.0 (2025-11-30)

**Feature** Allow configuring a daily restart time. See <a href="https://github.com/theotherp/nzbhydra2/issues/1002">#1002</a>

**Feature** Also search in archived entries when checking for download completion for sabnzbd downloads.

**Feature** SVG as favicon. Also removes the black background on supported (basically any modern) browsers (so you may need to get used to a new-ish icon in your browser). See <a href="https://github.com/theotherp/nzbhydra2/issues/1019">#1019</a>

**Fix** Delete indexers and their related data from the database when removed from the config. See <a href="https://github.com/theotherp/nzbhydra2/issues/1022">#1022</a>

**Fix** Remove old linux wrapper binary from list of files to update. See <a href="https://github.com/theotherp/nzbhydra2/issues/1020">#1020</a>

**Fix** Fix memory leak in downloader status footer causing browser tab to freeze over time. See <a href="https://github.com/theotherp/nzbhydra2/issues/982">#982</a>



### v8.0.0 (2025-11-16)

**Feature** Passwords for users are finally encrypted (and salted) and not stored in plaintext in the config. See <a href="https://github.com/theotherp/nzbhydra2/issues/908">#908</a>

**Feature** Sensitive data like proxy credentials and indexer API keys are now obfuscated in the config. They can still be read by any NZBHydra instance, but automated sniffing tools will no longer be able to read these values from the saved config. Making this more secure would make other features like backups much less convenient, so I decided to go with this middle ground approach.

**Fix** NZBGeek queries will not be truncated to 6 words.

**Fix** Properly encode characters in queries. See <a href="https://github.com/theotherp/nzbhydra2/issues/1023">#1023</a>



### v7.19.2 (2025-09-26)

**Fix** Actuator endpoint (for health checks and infos and so on) are only available to admin users



### v7.19.1 (2025-09-19)

**Fix** Fixed wrapper scripts failing to launch when customVmOptions is null in config. See <a href="https://github.com/theotherp/nzbhydra2/issues/1016">#1016</a>



### v7.19.0 (2025-09-18)

**Feature** Configure external tools once. Sync your indexers to them manually and automatically whenever you change your indexer config. See <a href="https://github.com/theotherp/nzbhydra2/issues/1014">#1014</a>

**Fix** Replace slash and quotation marks in download name sent to sabNZBd. See <a href="https://github.com/theotherp/nzbhydra2/issues/1015">#1015</a>



### v7.18.0 (2025-09-17)

**Feature** When downloading results as ZIP is not possible show a button to copy links for selected results to the clipboard. See <a href="https://github.com/theotherp/nzbhydra2/issues/996">#996</a>

**Feature** Add custom options to main process on startup. See <a href="https://github.com/theotherp/nzbhydra2/issues/985">#985</a>

**Fix** Fixed configuration of Radarr v6. Removed distinction between v1/v2 and v3+ of *arr because v3 has been around long enough. See <a href="https://github.com/theotherp/nzbhydra2/issues/1012">#1012</a>

**Fix** Made the checkmark in the torbox downloader icon better visible.

**Fix** Downloads to torbox should now be added to the history. This required a rewrite of the overall download handling so hopefully everything still works... See <a href="https://github.com/theotherp/nzbhydra2/issues/1007">#1007</a>

**Fix** Downloads to torbox that were already cached are now shown as downloaded successfully.

**Fix** When downloading multiple results using the UI each result will be handled individually so that errors will not affect the other downloads.

**Fix** Fix regex in python wrapper. See <a href="https://github.com/theotherp/nzbhydra2/issues/998">#998</a>



### v7.17.0 BETA (2025-09-13)

**Feature** NZBHydra will attempt to reduce the size of the database on shutdown. This is experimental which is why I'll release this version as a beta first.

**Fix** Do not warn about indexer access restrictions when using Torbox. It's up to you to keep in line with indexer restrictions.



### v7.16.3 (2025-09-06)

**Fix** I did break something. NZB downloads via browser should have the correct media type again. See <a href="https://github.com/theotherp/nzbhydra2/issues/1011">#1011</a>



### v7.16.2 (2025-09-04)

**Fix** Hopefully fixed magnet handling for Torbox. I neither use Torbox nor Torrents myself and don't know much about magnet links. Hopefully I didn't break something else in the process. See <a href="https://github.com/theotherp/nzbhydra2/issues/1010">#1010</a>

**Fix** Adapt indexer caps check to gingadaddy's responses. You may need to run a new caps check. They only support IMDB IDs you you should enable ID conversion in the searching config. See <a href="https://github.com/theotherp/nzbhydra2/issues/634">#634</a>



### v7.16.1 (2025-09-03)

**Fix** Skip empty attributes, may fix gingadaddy issues. See <a href="https://github.com/theotherp/nzbhydra2/issues/634">#634</a>



### v7.16.0 (2025-07-27)

**Feature** Added newznab and torznab support for Torbox. You can add it as two separate indexers from the presets. It should now be possible to send any torrent or usenet results (from torbox or anywhere else) to Torbox. This may break some stuff (sorry, let me know). See <a href="https://github.com/theotherp/nzbhydra2/issues/1005">#1005</a>

**Fix** If an external URL for a downloader is set it's used as link target for the downloader icon in the lower left. See <a href="https://github.com/theotherp/nzbhydra2/issues/999">#999</a>

**Fix** Support results with type application/x-bittorrent;x-scheme-handler/magnet. See <a href="https://github.com/theotherp/nzbhydra2/issues/997">#997</a>



### v7.15.3 (2025-07-04)

**Fix** External API stats requests should work again.



### v7.15.2 (2025-06-19)

**Fix** Show webp covers. See <a href="https://github.com/theotherp/nzbhydra2/issues/995">#995</a>



### v7.15.1 (2025-06-17)

**Fix** Button to downloads results as zip file was gone. I wanted it to be hidden for torbox results and it never showed up. I don't understand my GUI code anymore so now it will be shown even if it doesn't work for Torbox. See <a href="https://github.com/theotherp/nzbhydra2/issues/994">#994</a>



### v7.15.0 (2025-06-14)

**Feature** Torbox can now be searched via the GUI. You can search by query or by ID (movies and TV shows) and send the results individually or in a batch to your Torbox downloader. The selected category will have no influence on the search results but Movies and TV will allow you to search using autocomplete.



### v7.14.2 (2025-06-09)

**Fix** Increased checking delay for nzb.su/life even more as some users were still rate limited. See <a href="https://github.com/theotherp/nzbhydra2/issues/990">#990</a>

**Fix** Increased timeout when sending NZBs to Torbox. The initial value was too low because I didn't consider that sending NZBs for huge files would take longer for a downloader that's not on the local network. The timeout is now a generous 90 seconds which should allow uploading an NZB for a 75GB result with 1MBit/s. If that's now enough what are you even doing?



### v7.14.1 (2025-06-02)

**Fix** nzb.su / nzb.life caps check should now actually work. I previously didn't have VIP access and couldn't test it. See <a href="https://github.com/theotherp/nzbhydra2/issues/990">#990</a>



### v7.14.0 (2025-05-30)

**Feature** Extended "Replace umlauts" feature to also replace diacritics, e.g. "è" will be replaced with "e"

**Fix** With quick filter buttons to be preselected they would also be preselected if they weren't even shown, resulting in filtering unrelated result categories, e.g. filtering audiobooks for "1080p". See <a href="https://github.com/theotherp/nzbhydra2/issues/992">#992</a>



### v7.13.2 (2025-05-28)

**Fix** Configuration of *arr should work again. Sorry for the version spam ;-)



### v7.13.1 (2025-05-28)

**Fix** Check for nzb.life in host. See <a href="https://github.com/theotherp/nzbhydra2/issues/990">#990</a>

**Fix** Send NZB to black hole via button in results list



### v7.13.0 (2025-04-28)

**Feature** Support mass sending NZBs to black hole folder. See <a href="https://github.com/theotherp/nzbhydra2/issues/984">#984</a>

**Feature** Always redirect downloads to NZB Finder. See <a href="https://github.com/theotherp/nzbhydra2/issues/989">#989</a>

**Fix** Search or download history entries could contain wrong usernames. Existing history entries will not be fixed, this only affects new entries.

**Fix** Hopefully prevent rate limiting when checking nzb.su limits. See <a href="https://github.com/theotherp/nzbhydra2/issues/988">#988</a>



### v7.12.3 (2025-01-30)

**Fix** Fix parsing when indexers return empty newznab attributes. This should fix searches for an indexer which you may know (or not).

**Note** On a personal note: I had a heart attack a week ago and had to be reanimated. Without going into details bug fixes may take some more time in the near future. Take care.



### v7.12.2 (2025-01-24)

**Note** This is an internal build without any added functionality. Sorry.



### v7.12.1 (2025-01-12)

**Fix** Workaround for parsing of results for an indexer which had to restore from a backup lately. Results will show no category until they fix the issue on their side.



### v7.12.0 (2025-01-10)

**Feature** If enabled log and/or store username for NZB links. This way when sending a link to be downloaded from hydra the username that caused the download will be known. See <a href="https://github.com/theotherp/nzbhydra2/issues/981">#981</a>

**Fix** Fix paging for search / download / notification history.

**Fix** Hopefully actually fix ipv6 reverse proxies access. See <a href="https://github.com/theotherp/nzbhydra2/issues/980">#980</a>



### v7.11.3 (2025-01-03)

**Fix** Repeating a TV search from the search history would instead search for all TV results.

**Fix** Filtering for 3D using the quick filter button filtered for the wrong term. See <a href="https://github.com/theotherp/nzbhydra2/issues/977">#977</a>

**Fix** IPv6 reverse proxies would result in error 500. See <a href="https://github.com/theotherp/nzbhydra2/issues/980">#980</a>



### v7.11.2 (2024-12-30)

**Fix** Some images (like the torbox icon) were not visible. Fixed it and added a test to prevent this in the future.



### v7.11.1 (2024-12-29)

**Fix** Another one of those times where I tried to improve something but broke it. For some users downloading results didn't work. This is hopefully fixed now. It worked fine for me locally and in the automated tests.



### v7.11.0 (2024-12-29)

**Feature** Support for torbox.app as a usenet downloader. They allow sending NZBs to them and you can access the downloaded stuff via web or multiple integrations like FTP, WebDAV, etc. Using them as a search engine or to download torrents will / may come later.

**Feature** Improve IPv6 support. Thanks @ Ruakij. See <a href="https://github.com/theotherp/nzbhydra2/issues/975">#975</a>

**Fix** Remove unneeded file from generic release which increased the size of the architect by a whopping 100MB.

**Fix** Only show option for primary downloader if multiple downloaders are enabled.

**Fix** Sometimes downloads from the search result history could not be downloaded again.



### v7.10.2 (2024-12-04)

**Feature** Improve error message when communication with an indexer fails.

**Fix** Mapping IP addresses to host names (enabled in the logging config) may cause a huge delay when accessing NZBHydra from inside a local network. The tooltip warning about this was probably too small. The mapping will now be aborted after a short timeout.



### v7.10.1 (2024-11-13)

**Fix** The status of downloads was not properly updated for sabnzbd downloads. Previously unmapped downloads will keep their wrong status in the history because it would be a pain to retroactively update them. See <a href="https://github.com/theotherp/nzbhydra2/issues/968">#968</a>

**Fix** Do not use IMDB IDs for indexers that don't support them. This would happen when using the TV search function in the ID and selecting a result from the autocomplete.

**Fix** When autocomplete images were proxied they could not be loaded a second time.

**Fix** The log anonymizer used when you create debug infos removed too much, sometimes resulting in missing information.



### v7.10.0 (2024-11-12)

**Feature** Previously the way forbidden words would be excluded from queries depended on the backend and, to a certain degree, on the indexer but in some cases -- would be used as a prefix which is only supported by many indexers. NZBHydra will now attempt to automatically detect if and how certain words may be excluded from a query. This will either happen during a caps check or on the first search request where needed.

**Note** Added some more infos in the notifications section. Thanks, @pikeas. See <a href="https://github.com/theotherp/nzbhydra2/issues/660">#660</a>



### v7.9.0 (2024-11-10)

**Feature** Added new(ish) indexer Digital Carnage as preset.

**Fix** Fixed name of indexer missing in logs.

**Fix** Prevent 404s from missing UI resources. See <a href="https://github.com/theotherp/nzbhydra2/issues/971">#971</a>

**Note** Added note to the stats page that indexer scores are not affected by the time range selection.



### v7.8.0 (2024-10-20)

**Feature** Proxy images from indexers and media providers. See <a href="https://github.com/theotherp/nzbhydra2/issues/970">#970</a>



### v7.7.0 (2024-10-03)

**Feature** Configure the number of recent searches shown in the search bar dropdown.



### v7.6.0 (2024-09-15)

**Feature** Quickfilters now support regular expressions. Surround them with / to mark them as such. See <a href="https://github.com/theotherp/nzbhydra2/issues/969">#969</a>

**Fix** When converting from media IDs all IDs will be used where possible instead of returning on the first fail. See <a href="https://github.com/theotherp/nzbhydra2/issues/964">#964</a>



### v7.5.0 (2024-08-17)

**Feature** Filter NZBKing results for query words to get rid of some of the trash. See <a href="https://github.com/theotherp/nzbhydra2/issues/960">#960</a>

**Feature** Added SceneNZBs.com to indexer templates. If you want german or spanish results make sure to add the newznab IDs in the categories config. For example for german UHD movies add 2145. You can find out the IDs by browsing the categories on the indexer website.

**Feature** The config box shown when you add an indexer can now show additional information about an indexer. In this first instance you'll find the note about SceneNZBs. If you can think of stuff which should be shown for individual indexers please let me know.

**Fix** Daniel Kastner fixed API access to NZBKing. See <a href="https://github.com/theotherp/nzbhydra2/issues/965">#965</a>

**Fix** Improved title detection for NZBKing.

**Fix** Some fonts could not be loaded since the UI rewrite.



### v7.4.0 (2024-08-10)

**Feature** Support for NzbIndex Beta and NZBKing. Big thanks to Daniel Kastner for implementing this. See <a href="https://github.com/theotherp/nzbhydra2/issues/960">#960</a>

**Fix** Prevent indexer searches with null IDs. See <a href="https://github.com/theotherp/nzbhydra2/issues/961">#961</a>

**Fix** Support multiple entries in X-Forwarded-Host header. See <a href="https://github.com/theotherp/nzbhydra2/issues/963">#963</a>



### v7.3.0 (2024-07-13)

**Feature** Add support for the appropriately named WtfNzb. Only query based searches are supported. See <a href="https://github.com/theotherp/nzbhydra2/issues/275">#275</a>



### v7.2.3 (2024-06-10)

**Fix** Roll back changes that causes errors when downloading NZBs (which kinda sounds like I did those on purpose, but I didn't, really!) See <a href="https://github.com/theotherp/nzbhydra2/issues/957">#957</a>



### v7.2.2 (2024-06-08)

**Fix** Much ado about nothing - actually got the disappearing images fixed quicker than I thought I would. Sorry for spamming releases ;-)



### v7.2.1 (2024-06-08)

**Fix** Aaargh the UI changes made for the auto theme made most images disappear. I had to roll that feature back until fixed. Why do I only notice these things a couple of minutes after making a release?



### v7.2.0 (2024-06-08)

**Feature** Add addons for min/max age and size in the search mask. See <a href="https://github.com/theotherp/nzbhydra2/issues/951">#951</a>

**Feature** Another feature from Saurori. A new "auto" theme will select the bright or dark theme depending on the browser / OS theme setting.

**Fix** Correctly marked releases as final and added release dates. See <a href="https://github.com/theotherp/nzbhydra2/issues/955">#955</a>

**Fix** Restore shift click functionality. See <a href="https://github.com/theotherp/nzbhydra2/issues/954">#954</a>

**Fix** Updated the windows build libraries. This requires DLL files to be installed (alongside the main `core.exe´ file). They were previously included in the exe but now need to be provided alongside.

**Fix** Fixed parsing of binsearch results. It's still a bit iffy (and I personally think the quality of results isn't worth it) but at least you get some results. See <a href="https://github.com/theotherp/nzbhydra2/issues/920">#920</a>



### v7.1.0 (2024-05-23)

**Feature** Saurori updated the CSS again. The search results table will now collapse its columns into rows on phones which should make the table actually usable there. See <a href="https://github.com/theotherp/nzbhydra2/issues/947">#947</a>



### v7.0.0 (2024-05-19)

**Feature** It tooks just five years (or eight if you want to count the release of v1) but NZBHydra finally got a responsive design! Huge thanks to saurori for updating the UI code! There's still room for improvement, of course, but it's a huge step up. See <a href="https://github.com/theotherp/nzbhydra2/issues/947">#947</a>

**Fix** With the update loop (see 6.2.1) for every update a new backup was created, in some cases filling the hard drive. I now make sure a backup is only created if the last one is old enough.



### v6.2.1 (2024-05-12)

**Fix** Unfortunately the automatic update is broken with the new wrappers introduced in 6.0.0. And I tested it so thoroughly (I thought). NZBHydra would shut down for an update but not actually update, with automatic updates resulting in a loop :-(

**Fix** Days without a buggy release: 0. Fix invalid link returned from DETAILS function. See <a href="https://github.com/theotherp/nzbhydra2/issues/943">#943</a>

**Fix** Fix custom quick filter preselect validation. Thanks, OothecaPickle!



### v6.2.0 (2024-05-12)

**Feature** Support DETAILS function from Newznab API spec. See <a href="https://github.com/theotherp/nzbhydra2/issues/942">#942</a>

**Feature** Option to show user agent in search history. See <a href="https://github.com/theotherp/nzbhydra2/issues/940">#940</a>

**Note** I've removed the old binary of the linux wrapper. It was always a bit hard to get it running and it's easier to just run the python wrapper file directly.



### v6.1.1 (2024-04-03)

**Fix** Make sure settings yml file can be written to prevent file corruption



### v6.1.0 (2024-04-02)

**Fix** Exit codes < 0 are now correctly handled in the python wrapper.

**Fix** Show username in download history. See <a href="https://github.com/theotherp/nzbhydra2/issues/932">#932</a>

**Note** The linux binary nzbhydra2 is now deprecated. Please switch to directly running nzbhydra2wrapperPy3.py. 



### v6.0.0 (2024-04-01)

**Feature** I've completely rewritten the wrapper for windows. It's not a packaged python script anymore but an actually compiled binary. This has a couple of benefits: No more false positives from virus scanners (VirusTotal shows 5/72). No more temporary files not being cleaned up after a crash. The files are (a bit) smaller. I don't plan to compile the wrapper for anything but windows as it makes more sense and is easier to run the python wrapper instead.

**Feature** The temp folder can be set using the environment variable NZBHYDRA_TEMP_FOLDER. See <a href="https://github.com/theotherp/nzbhydra2/issues/894">#894</a>

**Fix** IPs or usernames were not shown in the history. See <a href="https://github.com/theotherp/nzbhydra2/issues/932">#932</a>

**Fix** Removed annoying and misleading warning regarding memory leaks when shutting down process.

**Fix** Improved logging of outdated wrappers.

**Fix** Properly remove system tray icon after shutdown



### v5.3.11 (2024-03-23)

**Feature** Support NZBIndex API. I'm honestly not sure if there's a difference in the results but you'll be able to get more than 250 results. See <a href="https://github.com/theotherp/nzbhydra2/issues/930">#930</a>

**Fix** Delete temporary file created during backup. See <a href="https://github.com/theotherp/nzbhydra2/issues/931">#931</a>



### v5.3.10 (2024-03-18)

**Fix** 5.3.9 didn't start properly. Sorry...



### v5.3.9 (2024-03-18)

**Fix** Secure dev endpoints that could be used to crash open NZBHydra instances. See <a href="https://github.com/theotherp/nzbhydra2/issues/923">#923</a>



### v5.3.8 (2024-02-18)

**Fix** When configuring external tools a trailing slash in the host value (e.g. http://localhost:1234/) would result in an error.

**Note** With the release of Sonarr v4 I've renamed the entry for Sonarr from v3 to v3+.



### v5.3.7 (2024-01-22)

**Feature** When you're making a search in the UI you can now choose to show the already received results. Until now you had to either wait, possibly until an indexer ran into a timeout or cancel without seeing any results at all. See <a href="https://github.com/theotherp/nzbhydra2/issues/914">#914</a>

**Feature** Add option to disable open port check. See <a href="https://github.com/theotherp/nzbhydra2/issues/912">#912</a>

**Fix** Fix filtering of history by time. See <a href="https://github.com/theotherp/nzbhydra2/issues/913">#913</a>



### v5.3.6 (2023-12-27)

**Fix** Add validation to quick filter buttons to ensure only valid values are saved.

**Fix** Negative quick filters are not case insensitive.

**Fix** Add quick filter word exclusion via ! to tooltip.

**Note** Removed the link to the subreddit.



### v5.3.5 (2023-11-27)

**Fix** The compiled python wrapper exes were unfortunately flagged as a virus / malware by some antivirus engines (wrongly, of course). Unfortunately I've been unable to find a solution that results in a flawless scan. The best I can achieve right now is getting the big ones to not flag it. I'll try to report the files as false positives. Sorry for the inconvenience. See <a href="https://github.com/theotherp/nzbhydra2/issues/901">#901</a>



### v5.3.4 (2023-11-20)

**Fix** Remove leading whitespaces in titles in search results. See <a href="https://github.com/theotherp/nzbhydra2/issues/900">#900</a>



### v5.3.3 (2023-11-20)

**Fix** Windows releases didn't run on intel CPUs (see what I wrote below about this being hard?). See <a href="https://github.com/theotherp/nzbhydra2/issues/899">#899</a>



### v5.3.2 (2023-11-18)

**Feature** Slightly changed the search results layout: Increased table width, increased title space, reduced row height. Let me know what you think.

**Fix** Windows release of 5.3.1 crashed on startup. I didn't catch that because my build pipeline only runs the linux executable and *usually* they behave the same. See <a href="https://github.com/theotherp/nzbhydra2/issues/899">#899</a>

**Fix** Windows wrappers didn't run on Windows 7. As you can see getting everything to work properly on windows is a pain in the ass. See <a href="https://github.com/theotherp/nzbhydra2/issues/899">#899</a>

**Note** If you're on windows you will probably get some errors on startup related to DLLs that could not be loaded. You can ignore these. They should be gone after you've updated the wrapper exes.



### v5.3.1 (2023-11-18)

**Fix** Use UTF-8 encoding when writing XML regardless of system encoding. This should ensure properly encoded results for japanese characters etc. See <a href="https://github.com/theotherp/nzbhydra2/issues/841">#841</a>

**Fix** Do not overwrite java executable provided as runtime parameter.



### v5.3.0 (2023-10-11)

**Feature** Custom quickfilters may also contain exclamation marks (!) to filter out words.



### v5.2.0 BETA (2023-09-22)

**Feature** In case of hard crashes of the main process it will automatically be restarted unless the last automatic restart was less than 15 seconds ago (to prevent loops)

**Note** Windows releases now only contain three exe files (and documents) and no more DLL files

**Fix** Hard crashes of the main process will now be logged properly. See <a href="https://github.com/theotherp/nzbhydra2/issues/892">#892</a>

**Note** All these changes require the wrapper files to be updated.

**Note** I also updated a lot of libraries - hopefully no bugs ;-)



### v5.1.11 (2023-09-01)

**Fix** Allow to configure Radarr v5 automatically. See <a href="https://github.com/theotherp/nzbhydra2/issues/889">#889</a>



### v5.1.10 (2023-07-21)

**Feature** You can now ask Binsearch to search in all usenet groups instead of just the most popular ones. See <a href="https://github.com/theotherp/nzbhydra2/issues/875">#875</a>

**Feature** Custom mappings can now be configured to only match parts of a string. For example you can use them to remove all dots in a query with a space or just remove all numbers or whatever. See <a href="https://github.com/theotherp/nzbhydra2/issues/879">#879</a>

**Fix** Filter out "no-cover.jpg" covers returned by NZB Finder. See <a href="https://github.com/theotherp/nzbhydra2/issues/872">#872</a>



### v5.1.9 (2023-07-04)

**Fix** Forbidden words were not correctly built for NZB Finder. See <a href="https://github.com/theotherp/nzbhydra2/issues/872">#872</a>



### v5.1.8 (2023-03-18)

**Fix** When making changes in the config that required a restart to be effective you wouldn't be asked to restart. This means that when enabling auth and not restarting, the UI would think auth was required but the backend wouldn't be able to process form logins, resulting in misleading error messages.



### v5.1.7 (2023-03-04)

**Feature** Allow filtering results by age in hours or minutes. See <a href="https://github.com/theotherp/nzbhydra2/issues/790">#790</a>

**Fix** Make download history age filter a numeric filter.

**Fix** Better handle indexer not supporting a certain function. See <a href="https://github.com/theotherp/nzbhydra2/issues/856">#856</a>

**Fix** The built-in update did not download the correct assets for generic runtimes. See <a href="https://github.com/theotherp/nzbhydra2/issues/857">#857</a>

**Fix** The wrapper script could not properly detect the installation type when not run from the project's base folder.

**Fix** Debug info creation failed with custom mappings configure.



### v5.1.6 (2023-02-23)

**Fix** Custom regex groups in custom query mapping didn't work. I also improved the handling of the test dialog.

**Fix** Animetosho (newznab) didn't work when added as a new indexer and searching in the anime category. See <a href="https://github.com/theotherp/nzbhydra2/issues/854">#854</a>



### v5.1.5 (2023-02-09)

**Feature** Improve UI error messages even more.

**Fix** Windows exe (no console) was bugged. So much stuff that can go wrong...

**Fix** Links in the discord releases channel were malformatted.

**Fix** Import from jackett didn't work. See <a href="https://github.com/theotherp/nzbhydra2/issues/832">#832</a>

**Fix** Uploading debug infos works again (with a different hoster).



### v5.1.4 (2023-02-09)

**Feature** Added flags to enable some checks in the wrapper to make it easier for package maintainer. See <a href="https://github.com/theotherp/nzbhydra2/issues/847">#847</a>

**Fix** The python2 wrapper didn't work. See <a href="https://github.com/theotherp/nzbhydra2/issues/845">#845</a>

**Fix** Improved handling of shutdown and unexpected errors in the windows wrapper executable.

**Fix** Fix 'undefined' error when trying to access various functions like sending URLs to your downloader. This was caused by a change in the framework where URLs with trailing slashes would not be matched anymore. See <a href="https://github.com/theotherp/nzbhydra2/issues/844">#844</a>

**Fix** Provide better error messages when UI functions failed. Hopefully this time without fucking up authentication...

**Fix** The ID search fix I added in 5.1.2? It only works for TV search. I had tested the indexers with query based TV searches and it worked and I had assumed it would work with movies as well.<br>
But that would be too easy, wouldn't it? NZBGeek does supporty any keyword in the TV search, but not for movies. Dog and NZBGeek do support keywords in movies, but they keywords are only applied to the title, so you can't provide the quality, i.e. you can's search for a movie by ID and filter it by quality (e.g. 1080p). As I can't properly determine if a query is to be part of the title or of the rest I will switch to regular searches whenever TV or movie searches are used for these indexers with queries present. See <a href="https://github.com/theotherp/nzbhydra2/issues/842">#842</a>



### v5.1.3 (2023-02-07)

**Feature** Show better error message when results from indexers could not be parsed. Hopefully helps find out why some users can't load their sonarr config remotely.

**Fix** The ID search fix I added in 5.1.2? It only works for TV search. I had tested the indexers with query based TV searches and it worked and I had assumed it would work with movies as well.<br>
But that would be too easy, wouldn't it? Actually, nzbgeek and dog support any query in a tvsearch but with a movie search the keywords are matched only against the title. So searching for 1080p releases from 2023 doesn't work, but searching by the title of a movie instead of its ID will. As I can't properly determine if the keyword is a title or not I will for these indexers switch movie searches to keyword based searches when keywords are present. I will make some more tests when I have time to properly determine for the indexers I have access to what they actually support and keep track of it.



### v5.1.2 (2023-02-05)

**Feature** Package / docker image maintainers which make changes to the wrapper files can disable them by setting the environment variable NZBHYDRA_DISABLE_WRAPPER_CHECK. See <a href="https://github.com/theotherp/nzbhydra2/issues/839">#839</a>

**Feature** You can call the endpoint /actuator/health/ping to check if NZBHydra2 is up. Authentication will not be required. See <a href="https://github.com/theotherp/nzbhydra2/issues/837">#837</a>

**Fix** After importing trackers from jackett saving the resulting config would sometimes fail. See <a href="https://github.com/theotherp/nzbhydra2/issues/832">#832</a>

**Fix** Don't show a notification was disabled when it actually wasn't because temporary errors are ignored. See <a href="https://github.com/theotherp/nzbhydra2/issues/840">#840</a>

**Fix** Previously some indexers did not support TV search without IDs. This seems to have been fixed so now TV / movie search will be used even with keyword based queries. See <a href="https://github.com/theotherp/nzbhydra2/issues/842">#842</a>



### v5.1.1 (2023-01-23)

**Fix** Due to a change in the framework for some users autocomplete for media searches would show an error and not return results. Even though the fix is easy (reset the website's cache in the browser) I added a fix on my side as it seems to affect more users than I initially thought.

**Fix** For big databases the initial migration may fail because of not enough memory.

**Fix** The linux executables lost their permissions flags when packed so you had to chmod +x them. Now they should be executable by default.



### v5.1.0 (2023-01-22)

**Feature** I thought I couldn't provide an ARM binary but thanks to a hint by thespad I can now build them. So now you'll be able to run NZBHydra without Java on ARM64 machines. You still will need python to run the wrapper because I was unable to compile the wrapper but that should be a minor problem because you couldn't execute it before either...



### v5.0.8 (2023-01-22)

**Fix** Fixed performance logging. In 5.0.6 I disabled it, now it actually works.

**Fix** Never try to update automatically when running docker.

**Fix** Parsing sabnzbd remaining time was broken.



### v5.0.7 (2023-01-22)

**Fix** Alright, so the binary fix from 5.0.6 didn't fix anything but made it worse. But now I've found a way to make the binary run for everybody (I hope, who knows by know).



### v5.0.6 (2023-01-21)

**Fix** NZBHydra wouldn't start with performance logging enabled. So many corner cases...

**Fix** Starting NZBHydra on linux via the nzbhydra executable didn't work and you'd get an error mentioning zlib. For some wild reason I don't understand this was not caused by the actual main binary but by the compiled wrapper. So running NZBHydra via python wrapper worked. I've compiled the wrapper on another machine and it worked. Why? I don't know. Do I give a fuck by now? Nope.



### v5.0.5 (2023-01-21)

**Feature** Include service scripts for windows and linux in generic release

**Feature** The previously compiled binaries did not start on all linux distros. I switched to an older distro to compile the binary so it hopefully is also runnable on older distros.



### v5.0.4 (2023-01-22)

**Fix** With many indexers searching at the same time some accesses would not complete



### v5.0.3 (2023-01-21)

**Fix** Downloader icons were not shown



### v5.0.2 (2023-01-20)

**Fix** Autocomplete pictures and alternative themes were not loaded when using an URL base

**Fix** Outdated wrapper file warning was shown by mistake



### v5.0.1 (2023-01-20)

**Fix** Such a big release and it all went to hell. Due to a last minute change my tests with auth enabled hydra wouldn't start. Sorry for that.



### v5.0.0 BETA (2023-01-02)

**Feature** Massive upgrade of the underlying framework and used libraries. Java is not needed anymore in most cases. Highly increased startup and memory performance (on my machine using docker and as a fresh install it starts in 0.9 seconds and uses 180MB memory now versus 9 seconds and 332MB memory before). This is the result of weeks of work and testing. I hope everything goes as smooth as possible.

**Feature** Update of database to a newer version. This requires a recreation of the whole database which hopefully will be executed automatically and without errors ;-)

**Feature** Improve startup time by moving some tasks into the background.

**Feature** Improve performance when handling search results and making HTTP calls.

**Feature** Ensure integrity of database when creating backup.

**Feature** Only delete old backups if a newer one exists.

**Fix** Prevent some misleading error messages that were shown when shutting down.



### v4.7.5 (2022-12-17)

**Fix** Configure separate indexers in lidarr using categories. See <a href="https://github.com/theotherp/nzbhydra2/issues/802">#802</a>



### v4.7.4 (2022-12-14)

**Fix** Hopefully make the java update message disappear after a java update. See <a href="https://github.com/theotherp/nzbhydra2/issues/810">#810</a>



### v4.7.3 (2022-12-06)

**Note** A future update will require Java 17. To prepare for that a message will be shown asking you to update your system accordingly. If you're running NZBHydra2 in docker you don't need to do anything.

**Feature** Set the environment variable NZBHYDRA_DISABLE_UPDATE to true to disable the NZBHydra update mechanism (similar as to when it's run inside docker). This can be used by package maintainers. See <a href="https://github.com/theotherp/nzbhydra2/issues/809">#809</a>



### v4.7.2 (2022-11-30)

**Fix** Handle results without date.

**Fix** Fix typo in apprise notification handler.

**Fix** Hopefully fix notification sending test on arch-nzbhydra2. See <a href="https://github.com/theotherp/nzbhydra2/issues/806">#806</a>

**Fix** Fix automatic configuration of Lidarr. See <a href="https://github.com/theotherp/nzbhydra2/issues/802">#802</a>

**Note** As you can see development has slowed down a bit. The reason is kind of a mix of burnout, a new job and some other stuff. I'll try to get most bugs fixed faster and get back to some new features next year.



### v4.7.1 BETA (2022-09-18)

**Feature** Improve display of errors on startup.

**Fix** Properly handle errors that occur during the detection of open ports.



### v4.7.0 BETA (2022-09-18)

**Feature** Use custom mappings to transform indexer result titles. Use this to clean up titles, add season or episode to it or whatever. See <a href="https://github.com/theotherp/nzbhydra2/issues/794">#794</a>

**Fix** Some of you have an instance running which is exposed to the internet, without any authentication method. I previously tried to recognize this by some heuristic which was a bit naive and caused a lot of false positives. NZBHydra will now periodically try to determine your public IP and actually check if the used port is open. This might still not always work (e.g. in when you're running it using a VPN in which case I guess you know what're doing. Ultimately it's up to you to get your shit together.

**Fix** Only warn about settings violating indexers' rules if the indexers are actually enabled.

**Fix** Fix saving config with custom mappings.



### v4.6.1 (2022-08-23)

**Fix** Fix startup error for new instances. Thanks @ cdloh.



### v4.6.0 (2022-08-22)

**Feature** Add option to replace german umlauts and special characters.



### v4.5.0 BETA (2022-07-09)

**Feature** Automatically use NZB access and adding types required by certain indexers. See <a href="https://github.com/theotherp/nzbhydra2/issues/784">#784</a>.

**Feature** Add debug logging for category mapping.



### v4.4.0 (2022-06-26)

**Feature** Add validation to ensure your configuration matches the requirements of a certain indexer.

**Feature** Warn when exposing NZBHydra to the internet via host 0.0.0.0 with no authentication enabled.

**Note** In the same vein I decided to remove the option to ignore warnings when saving the config. You'll just have to live with it or, ideally, fix the things causing the warnings.

**Note** All the above stems from the fact that a lot of people (=idiots) have their NZBHydra (or *arr) instances wide open to the world without any authentication whatsoever. DO NOT DO THAT! People will steal your API keys and possibly get your indexer access disabled or revoked for good. I'm trying to automatically detect that but it's not easy distinguishing valid accesses from fraudulent ones.



### v4.3.3 (2022-06-15)

**Fix** Fix error when using an HTTP proxy without username / password.

**Fix** Use API hit information from indexer request when no download information was provided. In that case calculate the downloads from the history. See <a href="https://github.com/theotherp/nzbhydra2/issues/778">#778</a>

**Fix** Fix API hit and download detection for DogNZB.

**Fix** Add the current API hit to the number of reported API hits in response.

**Fix** Fix name of logging marker "Custom mapping" (was "Config mapping").



### v4.3.2 (2022-06-13)

**Fix** Fix use of groups in custom search request mapping. See <a href="https://github.com/theotherp/nzbhydra2/issues/700">#700</a>

**Fix** Fix download of backup files. See <a href="https://github.com/theotherp/nzbhydra2/issues/772">#772</a>

**Note** The mysterious issues with connections to indexers failing (and perhaps some other issues) were caused by changes in the linuxserver.io image and should be fixed by now.



### v4.3.1 (2022-05-02)

**Note** I removed the OpenAPI docs as for some really weird reason it may have introduced some unexpected bugs when connecting to indexers or even when trying to update the database



### v4.3.0 (2022-04-03)

**Feature** Allow to configure an indexer's API path. See <a href="https://github.com/theotherp/nzbhydra2/issues/766">#766</a>

**Feature** OpenAPI docs are now available under http://127.0.0.1:5061/v3/api-docs/. This will only be interesting for very few (if any) users. Unfortunately I couldn't get the swagger UI working. You'll have to visit http://127.0.0.1:5061/swagger-ui/index.html and paste the api-docs URL.



### v4.2.1 (2022-03-24)

**Note** Added a banner of and link to NewsDemon. Thanks for sponsoring me!

**Fix** The dismiss button for the banner shown after an automatic update has been installed didn't work reliably. See <a href="https://github.com/theotherp/nzbhydra2/issues/737">#737</a>



### v4.2.0 (2022-03-04)

**Feature** Add entry to display options to always show result titles. By default they're hidden when grouping results with the same name. See <a href="https://github.com/theotherp/nzbhydra2/issues/763">#763</a>

**Feature** Add dismiss button to banner shown after an automatic update has been installed. See <a href="https://github.com/theotherp/nzbhydra2/issues/737">#737</a>

**Fix** Use link to comments as detail link for torznab results. For some indexer the details would previously go to the download link. See <a href="https://github.com/theotherp/nzbhydra2/issues/758">#758</a>

**Fix** Only show video related quick filter buttons when searching in a TV or movie category. See <a href="https://github.com/theotherp/nzbhydra2/issues/732">#732</a>

**Note** I'm currently testing a new version of the database library.  This new version may hopefully be a bit more performant, may result in smaller database files (for those suffering from very larg ones) and / or give me options to fine tune how data is compacted (for those where a lot of IO is produced). Unfortunately it means that the old database needs to be migrated which is always a bit hairy. If you're interested in helping me by testing an alpha version please leave me a note in <a href="https://github.com/theotherp/nzbhydra2/issues/764" target="blank">this github Issue</a>.



### v4.1.0 (2022-01-30)

**Feature** Allow certain notifications to be filtered (not shown / being sent). See <a href="https://github.com/theotherp/nzbhydra2/issues/761">#761</a>

**Fix** Change shebang for python 3 wrapper so that it siginifies being a python 3 script.



### v4.0.2 (2022-01-30)

**Fix** Fix automatic configuration of Sonarr v3. See <a href="https://github.com/theotherp/nzbhydra2/issues/753">#753</a>



### v4.0.1 (2022-01-10)

**Fix** Properly read X-Forwarded-For header and original IP.

**Fix** Execute connection check after an indexer's API key has changed.



### v4.0.0 (2022-01-02)

**Feature** Update framework libraries and add support for Java 17.

**Feature** NZBHydra now (hopefully) properly supports indexers that return more than 100 results per API page. When I started developing 8 years ago no indexer I knew of returned more than 100 results, now some return 500 or even 1000. That obviously often tremendously reduces the API hits needed to fill a page or find a certain result. NZBHydra will now request 1000 results (many indexers will still only return 100) per page. The page size of the results returned by NZBHydra is still 100 (if not overwritten in the API request). The amount of API hits made by local programs doesn't matter and the time and performance overhead are negligible. Please note that these changes required some hefty changes in the deeps of the search logic and may have produced some bugs. Let me know if it works as expected.

**Feature** Show assigned colors of indexers in config list.

**Note** Happy new year!



### v3.18.4 (2021-12-11)

**Fix** Update logging library to a newer version due to a security issue. This isn't much of an issue, in my opinion, as I use a different library although this one is used by others. It also only affects JDKs that are older than a year and it's not an issue on docker containers.



### v3.18.3 (2021-12-06)

**Fix** Added nzbgeek to the list of indexers which don't support movie/tvsearch searches without IDs.



### v3.18.2 (2021-12-06)

**Fix** Some indexers do not support movie/tvsearch type queries without IDs but with word based queries (I know of nzbplanet and dognzb). For these indexers the search type is automatically switched to search when no IDs but a word query is given.



### v3.18.1 (2021-12-01)

**Fix** Fix exception when unexpected java version is found. Why the fuck does every JDK have to have its own version format?



### v3.18.0 (2021-11-27)

**Fix** Make sure that when the NZBHydra API is accessed with a duplicate /api in the URL this is not interpreted as wanting to only use an indexer with the name "api".

**Feature** Abort on startup if incompatible Java version is used.



### v3.17.3 (2021-10-05)

**Fix** Ugh, don't ask. I'm glad that releases don't cost anything.



### v3.17.2 (2021-10-05)

**Fix** The "What's new" views were empty. If you want the gritty details: I make a call to the backend /updates/changesSinceUpTo/3.17.1 which is supposed to return all changes between the current version and 3.17.1, in this example. For some stupid reason the backend framework converts the 3.17.1 to 3.17 which means for the running version 3.17.0 the changes between 3.17 and 3.17.0 were shown which are obviously empty.



### v3.17.1 (2021-10-05)

**Fix** Only allow (ZIP) files to be downloaded that were created by NZBHydra. See <a href="https://github.com/theotherp/nzbhydra2/issues/744">#744</a>.

**Fix** Hide button to download results as ZIP if access to indexer results is configured to work via redirect. See <a href="https://github.com/theotherp/nzbhydra2/issues/734">#734</a>.



### v3.17.0 (2021-10-03)

**Feature** Show beta releases in update section even when beta releases are disabled. You won't get notifications and automatic updates will still respect the config but you can then choose to install a beta version without having to switch to the beta branch. See <a href="https://github.com/theotherp/nzbhydra2/issues/730">#730</a>.

**Feature** Show loading spinner while loading more results. See <a href="https://github.com/theotherp/nzbhydra2/issues/729">#729</a>.

**Fix** Fix wrong API path used when configuring Radarr v4. See <a href="https://github.com/theotherp/nzbhydra2/issues/731">#731</a>.

**Fix** Fix display of fixes in version history (the little orange badge shown in the updates section next to this entry).

**Fix** Don't log output of URL calls when status 429 is returned (Too Many Requests).



### v3.16.2 BETA (2021-09-27)

**Fix** Fix missing quotation mark in base config (only used for new installations).



### v3.16.1 BETA (2021-09-27)

**Fix** Roll back release of 3.16.0 because of some problems with form based logins which need some more analysis.



### v3.16.0 BETA (2021-09-25)

**Feature** Add support for Java 16. Please not that there's no reason for you to just willy-nilly update the java major version (e.g. 11 to 16). Newer releases are not automatically better or safer. Installing patches (e.g. Java 11.0.0 to Java 11.0.2 or such) is enough. Java 17 is still not supported.

**Feature** Add "-xpost" to the list of trailing words to remove. See <a href="https://github.com/theotherp/nzbhydra2/issues/717">#717</a>.

**Fix** Make checkboxes and radioboxes grayscale because new browsers show them in weird blue. See <a href="https://github.com/theotherp/nzbhydra2/issues/727">#727</a>.



### v3.15.2 (2021-08-27)

**Fix** Remove dereferer.org from preset config and from any instances still using it. Modern browsers all support the Referrer-Policy header that is set by NZBHydra anyway.



### v3.15.1 (2021-08-05)

**Feature** When configuring an external tool like sonarr and forgetting to provide its URL base in the URL it will return a misleading response. Hydra will now recognize this case and show a helpful message.

**Fix** Fix sorting of search state messages.

**Fix** Log to browser console which quick filters don't match a result. This will help with debugging some issues in this area.



### v3.15.0 (2021-07-10)

**Feature** Debug infos can now be created and directly uploaded to https://ufile.io/ for easier sharing.

**Feature** The tooltip in the search results for the display of rejected, loaded and filtered results now also shows the number of filtered results for each reason (e.g. x results being too small, y results already downloaded).

**Feature** The "Searching... please wait" box now highlights indexer searches that produced results. The messages are also sorted by indexer name and start with the number of results to allow easier reading. See <a href="https://github.com/theotherp/nzbhydra2/issues/696">#696</a>.



### v3.14.2 (2021-05-23)

**Fix** Min and max size API parameters were ignored. See <a href="https://github.com/theotherp/nzbhydra2/issues/705">#705</a>



### v3.14.1 (2021-04-22)

**Feature** Added NZB360, Readarr and Mylar to mapped user agents. Thanks to SAS-1

**Fix** With the option to transform newznab categories enabled if provided categories of an API call could not be mapped to a category they weren't used at all. See <a href="https://github.com/theotherp/nzbhydra2/issues/704">#704</a>.



### v3.14.0 (2021-04-11)

**Feature** Custom mapping for queries and titles. This allows you to customize / change the values used by external tools or returned by metadata providers like TVDB. See <a href="https://github.com/theotherp/nzbhydra2/issues/700">#700</a>.



### v3.13.2 (2021-03-20)

**Fix** Fix connection check for nzbgeek. See <a href="https://github.com/theotherp/nzbhydra2/issues/695">#695</a>.

**Note** Java 16 is not supported. See <a href="https://github.com/theotherp/nzbhydra2/issues/697">#697</a>.



### v3.13.1 (2021-03-10)

**Fix** Fix external configuration of Readarr (0.1.0.520+). See <a href="https://github.com/theotherp/nzbhydra2/issues/693">#693</a>.



### v3.13.0 (2021-02-23)

**Feature** From now on I'll refer to the appropriate GitHub issues in the changelog (if I don't forget it).

**Fix** Improve category detection for MyAnonaMouse. See <a href="https://github.com/theotherp/nzbhydra2/issues/689">#689</a>.

**Fix** Don't crash GUI when result titles are empty. See <a href="https://github.com/theotherp/nzbhydra2/issues/690">#690</a>.

**Fix** Clarify the restrictions section in the auth config. See <a href="https://github.com/theotherp/nzbhydra2/issues/687">#687</a>.



### v3.12.0 (2021-02-13)

**Feature** Add button to send results to black hole from download history. See <a href="https://github.com/theotherp/nzbhydra2/issues/685">#685</a>

**Feature** Add support for custom parameters to be sent to indexers while searching. See <a href="https://github.com/theotherp/nzbhydra2/issues/647">#647</a>

**Fix** Download status bar did not update properly when the downloader was idle after a download. The bar will now be updated until either a new download is started or the bar is properly filled, representing the downloader's idle state. This should hopefully also fix the long-standing issue with the browser tab freezing / crashing after a while.

**Fix** Ensure that threads which send data to the frontend (like notifications or downloader status) are only active when a UI session (=browser tab) is open. Also only send downloader data if it's actually new (instead of e.g. repeatedly sending information that the downloader is idle.

**Fix** Remove code for nzbs.org :-(



### v3.11.4 (2021-02-08)

**Fix** Fix warning "Destroy method on bean..." when shutting down NZBHydra.

**Fix** Fix automatic configuration of Sonarr and Radarr v3.



### v3.11.3 (2021-01-31)

**Fix** Fix an issue where the backup folder was not properly validated when saving the config. Too bad I don't get paid by the update (=bug).



### v3.11.2 (2021-01-31)

**Fix** Fix a websocket issue when using a reverse proxy. Should've tested that better... If you're running NZBHydra behind a reverse proxy please see https://github.com/theotherp/nzbhydra2/issues/683#issuecomment-770444576.



### v3.11.1 (2021-01-31)

**Fix** Introduced a stupid bug in v3.11.0 which prevented all but one particular indexer from being selected. Sorry about that.



### v3.11.0 (2021-01-31)

**Feature** Implemented rate limiting for certain indexers which don't allow more than x hits in x seconds. If you know of such an indexer please let me know as this is hard coded and not configurable.

**Feature** Added option to disable "What's new" button after an automatic update was installed.

**Fix** Validate backup folder when saving config.

**Fix** Allow direct input for indexer color.

**Fix** Fixed an issue where animetosho results would show up as a warning in the log. The indexer contains NZB and/or torrent links combined in one feed. When you made an NZB or torrent search and a result only contained a link for the other type this would be shown as a warning. This message will now only be shown on debug level.

**Fix** Improve the connection check to sabNZBd so that false positives should be reduced (.i.e in NZBHydra connecting successfully to a proxy or other server is not interpreted as successful connection check).



### v3.10.1 (2021-01-28)

**Fix** Fix an issue with hydra using a base URL (e.g. /nzbhydra2).



### v3.10.0 BETA (2021-01-28)

**Feature** Enabled compression for resources sent to the browser. This shouldn't matter on local connections but save bandwidth should you want to use UI on a mobile browser (horrible as it looks).

**Feature** The GUI will now retrieve notifications, the downloader status and search state via WebSocket. This means that the browser keeps a connection to the server open and is only sent data when new data is available (e.g. when the downloader status actually changed). This should result in considerably fewer requests and (negligible) faster UI update times.



### v3.9.2 (2021-01-16)

**Feature** Added some code that allows me to post a link to adapt the logging config and to download the debug infos.

**Feature** Added config switch to add NZBs to downloader paused.

**Fix** Added some more logging and handling of edge cases for API limits.



### v3.9.1 (2021-01-16)

**Fix** Fixed an issue with time zones related to indexer API limits. It may only affect the log output but may also fix some problems with limit detection.



### v3.9.0 (2020-12-28)

**Feature** NZBHydra will now show the search results table even if all results were rejected. This way you can see the reason for the rejections without having to check the log.

**Fix** Show advanced features in downloader config if selected.



### v3.8.1 (2020-12-28)

**Fix** Remove NZBGeek from list of domains for which do disable SNI.

**Fix** Change text for toggle of advanced options in the config to "Advanced hidden" and "Advanced shown".



### v3.8.0 (2020-12-13)

**Feature** Add 'Show advanced' switch to config. I'd already tried to get this working twice - third time's the charm!.

**Feature** Add button to clear color for an indexer.

**Fix** Apply indexer colors to expanded results as well. To mark expanded results they're shown in a darker shade so it's recommended to use indexer colors which not only differ in lightness.



### v3.7.0 BETA (2020-12-13)

**Feature** New display option to hide 'Results as ZIP' button.

**Feature** New option to choose quickfilters that should be preselected.

**Feature** New option to select the primary downloader for which the footer will show the status.

**Fix** Re-add 'No category' to category selection which got lost in 3.5.0.

**Fix** The multiselect widgets in the config will now show the labels of the selected values, not their internal ID.

**Fix** 'Searching...' window was not closed when all found results were being filtered.

**Fix** Don't show the blue loading bar when checking for notifications.

**Fix** Report API errors as JSON instead of XML when appropriate.



### v3.6.0 (2020-12-05)

**Feature** When aborting an indexer search because no ID conversion was possible Hydra will now show a less... serious message. This is an expected problem, not an error.

**Fix** Remove ampersand (&) from titles when searching indexers as they're interpreted specially.



### v3.5.1 (2020-11-15)

**Fix** Fix linux wrapper executable.



### v3.5.0 (2020-11-15)

**Feature** Use (bigger) buttons for downloader category selection.

**Fix** Fix recognition of java version with recent OpenJDK update.



### v3.4.3 (2020-10-31)

**Fix** Fix error that ocurred when notifications without Apprise URLs were sent.



### v3.4.2 (2020-10-29)

**Fix** Fix error that ocurred when notifications without Apprise URLs were sent.



### v3.4.1 (2020-10-25)

**Fix** Fixed external configuration of Radarr and Sonarr V3 (wrt torrents).



### v3.4.0 (2020-10-25)

**Feature** Added age and source variables to download notification.

**Feature** The previously added "Download" notification was only for when a result was grabbed from Hydra. I've aded a notification for download completion, i.e. when the download finishes the download.

**Fix** Fixed external configuration of Radarr and Sonarr V3.



### v3.3.0 (2020-10-22)

**Feature** Added notifications for downloads.

**Fix** The button to send results to the downloader was not displayed in some cases.

**Fix** Apprise notifications sent via CLI containing quotation marks were truncated.



### v3.2.1 (2020-10-21)

**Fix** Prevent startup errors when migrating from certain older versions.



### v3.2.0 (2020-10-20)

**Feature** Allow using Apprise CLI to send notifications instead of Apprise API.

**Fix** Don't require Apprise API URL to end with /notify (will still work if you've already configured it that way).

**Fix** Anonymize notification URLs when writing debug infos.

**Fix** Prevent invalid expiry date setting and fix startup failing due to invalid setting.



### v3.1.0 (2020-10-18)

**Feature** Add button to test notifications.



### v3.0.0 BETA (2020-10-17)

**Feature** NZBHydra now allows to send and show notifications for certain events. You can request events on the <a href="https://github.com/theotherp/nzbhydra2/issues/631" target="blank">Github Issue</a>.

**Fix** Reduced the percentage of correct results an indexer must return for an ID based search for that ID to be determined to be usable for searches. This will hopefully make the caps check recognize more supported IDs without any false positives.

**Fix** Shorten torrent file names exceeding the maximum path length.

**Fix** Query generation was not properly used for indexers which support a certain search type but no IDs.

**Fix** Show a warning when more than 3 logging markers are enabled. Please only enabled them when requested by me. They reduce the performance and produce lots of irritating log output which hurts more than it helps unless I actually need it.



### v2.29.1 (2020-09-12)

**Fix** Use better name for indexer entries added to *arr.

**Fix** Fix issue with indexer names containing special characters when configuring *arr.



### v2.29.0 (2020-09-08)

**Feature** Added support for indexer priority when configuring Sonarr v3 and Radarr v3.

**Feature** Added support for automatic configuration of Readarr.

**Fix** Anonymize API key and URLs when logging *arr requests and responses.



### v2.28.1 (2020-09-08)

**Feature** Added Lidarr and Readarr to list of known user agents.

**Feature** The dialog for the configuration of external tools will now save the input for each tool and restore it the next time you open the dialog for that tool again.

**Feature** Support for indexer VIP expiry date 'Lifetime'. No logic behind it, just so you can enter and see that information.

**Fix** Improve layout of quick filter buttons in search results.



### v2.28.0 (2020-09-03)

**Feature** When using "Add links" to add NZBs to your downloader the links are usually calculated using the URL with which you accessed NZBHydra. This might be a URL that's not accessible by the downloader (e.g. when it's inside a docker container). You can now configure a URL in the downloading config that will be used for these links instead.

**Fix** Don't let the invisible update footer catch clicks meant for the elements behind it.



### v2.27.2 (2020-09-01)

**Fix** Use proper version for Radarr v3 (I used a develop version which returns 10.x).

**Fix** Reduce log output of exceptions.

**Fix** (Hopefully) improve detection of local IP address when binding to 0.0.0.0.



### v2.27.1 (2020-09-01)

**Feature** Support for Radarr v3 (see v2.27.0).



### v2.27.0 BETA (2020-08-31)

**Feature** You can now automatically add NZBHydra as an indexer to Sonarr / Radarr / Lidarr. You can choose to add it as a single entry or one for every configured indexer and if it should be added as newznab and/or torznab indexer.

**Fix** Close search history dropdown in search dialog when it was dragged.

**Fix** Make quick filters case insensitive.



### v2.26.0 (2020-08-24)

**Feature** Drag an entry from the search history to the search input to prefill it with the history entry's values. Then you can adapt them and search.

**Feature** Added quick filters for HEVC and x265. Added an option to always show quick filter buttons (i.e. for any type of search). You can also define custom quick filters.

**Feature** Show number of filtered and number of duplicate results on search results page.

**Fix** Fix layout of search input for movies and shows.

**Fix** Fix download of magnet links to black hole for some trackers.



### v2.25.0 (2020-07-02)

**Feature** When creating debug infos log all changes made to the config.

**Feature** Show dl/ul ratio indicator for torznab results (if not 100%). E.g. when '50%' is shown only half the download's size will be counted towards your ratio. Freelech torrents will be shown as such.



### v2.24.1 (2020-06-29)

**Fix** Generate query for book searches if enabled and book search not supported by indexer.

**Fix** Autofocus search input field (pretty sure that worked at some point).

**Fix** Catch illegal characters in hostname when configuring sabnzbd.



### v2.24.0 BETA (2020-06-22)

**Note** I've upgraded some of the libraries I used. This should ideally not change anything but to be sure I'll release this as prerelase first.

**Fix** Remove API keys in URL encoded log entries.



### v2.23.0 (2020-06-03)

**Feature** Double-click system tray icon to open GUI in browser.

**Feature** Click downloader image in footer to open it in a new tab.

**Feature** Add toggle to display options for search result groups being expanded by default.

**Feature** Add toggle to display options for the indicator of already downloaded results.

**Feature** Add toggle to display options to control display of already downloaded results. It's basically a filter.



### v2.22.5 (2020-05-27)

**Fix** Indexers which report the API and download limits were not properly selected when the hit limit was reached but the latest hit was more than 24 hours ago.

**Fix** Error while searching Animetosho.

**Fix** Properly recognize ID based searches returning too many results.



### v2.22.4 (2020-05-24)

**Fix** Fix problem with torznab introduced in last version (looking at me again, in this case).



### v2.22.3 (2020-05-24)

**Fix** Fix problem with paging introduced in last version (looking at me, in this case).



### v2.22.2 (2020-05-20)

**Feature** Add refresh buttons to search and download history.

**Fix** Properly handle indexers which report more results in an API response than they actually return (looking at you, wtfnzbs).



### v2.22.1 (2020-05-13)

**Fix** Last release was broken a bit...



### v2.22.0 (2020-05-13)

**Feature** Add filter for minimum # of seeders (in general and per tracker).

**Fix** It appears that the hashing algorithm used to check for the outdated wrapper files behaves differently on some machines / OSes. I switched to SHA1 which should reduce false positives. If you still get the wrapper warning and really updated all files let me know.

**Fix** Made sure that torznab results are never considered duplicates to anything. It could be argued that in some cases two torrents from public trackers may actually be the same but I consider that an edge case.



### v2.21.1 (2020-05-09)

**Feature** Make instructions what to update when your wrapper is outdated extra clear: Any wrapper file found in the folder must be updated, not just the one you're using to run hydra. If the message says to extract the ZIP into your nzbhydra folder I mean ALL THE FILES.

**Note** I moved my mail address from theotherp@gmx.de to theotherp@posteo.net.



### v2.21.0 (2020-05-08)

**Feature** NZBHydra will now try to fall back to similar results when an NZB download fails. This is only possible if it proxies the results instead of redirecting to the indexer so I've made that the default *for new installs*. It works by looking for results with the same title from other indexers which were found in the same search as the result of which the download failed.

**Fix** Covers were not shown for search results.

**Fix** Fix layout of tooltip icons ("?") in config in safari browser.



### v2.20.7 (2020-05-07)

**Fix** Execute check of outdated wrapper on startup to properly detect updated wrapper.

**Fix** Fix some more layout issues.



### v2.20.6 (2020-05-07)

**Fix** Revert tool to compile python wrapper to exe to older version as new exe files were (falsely!) recognized as a virus by *some* tools. To be clear, the files were never problematic. That means you'll have update the exe files or python scripts again.

**Fix** Fix decoding issue of settings file by python3 wrapper.



### v2.20.5 (2020-05-06)

**Feature** Mark results in GUI that already have been downloaded.

**Fix** Fix issue with notification about outdated wrapper files not being shown. NZBHydra will now nag you until you refresh the files.

**Fix** Revert layout fixes made in v2.20.4 because fuck CSS.



### v2.20.4 (2020-05-06)

**Feature** GC logging (for debugging of memory issues) is now configurable and disabled by default. This has required a change in the wrapper which means you'll have to manually update them if you're running NZBHydra on windows or are using the linux executable.

**Feature** Show current version and (if applicable) docker container infos on about page.

**Fix** Fix parsing of API limits from indexers' API responses using different formats.

**Fix** Don't show news for fresh installs.

**Fix** Fix some (minor) layout issues on the search page.



### v2.20.3 (2020-05-01)

**Feature** NZBHydra will recognize renamed indexers when saving the config. Renaming will no longer cause loss of stats and history for those indexers. You should have two indexers configured with the same host, API key and search type as this messes with the rename detection.

**Feature** Click covers in search results to show them in a pop-up.

**Fix** In some cases the download history could not be opened.



### v2.20.2 (2020-04-29)

**Feature** Added more substructures to the config GUI to make it a bit more clear.

**Feature** Replaced the config help pop-up pages with contextual help. Click the question marks neach to each field to get a bit more in-depth info.

**Feature** Add button to clear search input.

**Fix** Automatic update notification was also shown for manual updates.



### v2.20.1 (2020-04-28)

**Feature** Add button to debug infos tab to list all HTTP endpoints (useful for reverse proxy config).

**Fix** Search type SEARCH wasn't displayed in indexer config.

**Fix** Improve matching of indexer configs when reading jackett config.

**Fix** Restore display of button to send torrents to black hole.

**Fix** Try to fix circular loading error when creating backup.



### v2.20.0 (2020-04-26)

**Feature** Option to filter out results by language. Very few indexers provide the language in the results, though.

**Feature** You can now add self-signed certificates for any hosts you want to connect to. Just create a folder named 'certificates' inside the data folder, put your .crt files there and reload NZBHydra.

**Feature** Option to disable SSL verification for local hosts. (This was on by default so far).

**Feature** Support for saving NZBs to a black hole.

**Fix** Fix sorting by age in download history.

**Fix** NZBGet connection didn't honor SSL verification settings.

**Fix** Properly display last errror on indexer statuses page.

**Fix** Fix parsing of binsearch date on non-english locales.

**Fix** Properly recognize duplicate NZBs not added to sabNZBd.

**Fix** Improve matching of downloads to downloader entries where no external ID exists, i.e. those downloads resulting from API accesses.

**Fix** When using NZBGet the wrong NZB would be shown as downloading if the first entry in the queue wasn't the one downloading.

**Fix** Handle errors better while adding torrents to black hole or sending magnet links.

**Fix** Filter out quotation marks (") when searching NZBGeek.

**Note** I've added two settings for the database. Just ignore them unless told otherwise ;-)



### v2.19.6 (2020-04-23)

**Fix** With v2.15.0 I added the option to configure the backup folder and changed the path from being relative to the data folder to being relative to the main folder. That's not compatible with docker containers and broke the backup but I always insisted it wasn't my fault - it was, sorry.



### v2.19.5 (2020-04-20)

**Fix** Indexer caps check was not executed when adding a new indexer.

**Note** Happy 420. Stay inside. Stay healthy. Sorry for all the bugfix releases...



### v2.19.4 (2020-04-20)

**Fix** Fix error while reading API limits response from indexers which don't report oldest access time.



### v2.19.3 (2020-04-20)

**Fix** Fix error when searching torznab.



### v2.19.2 (2020-04-20)

**Fix** Fix error related to fallback.



### v2.19.1 (2020-04-20)

**Feature** Add debug output for determination of API/download limits.

**Fix** Corectly parse API/download limit information from NNTmux.



### v2.19.0 BETA (2020-04-19)

**Feature** Add option to set VIP expiry date for an indexer. You will be warned when the expiry date is near or has been reached.



### v2.18.0 BETA (2020-04-19)

**Feature** Added option to define a color for an indexer. Results from that indexer will be marked using that color.

**Fix** Some indexers apparently return all results for ID based searches when actually no results were found. In this case it will be handled as if no results were found.

**Fix** Adjust width of title box in search form when displaying results.

**Fix** Fallback to query generation was often not executed when it should've.



### v2.17.6 (2020-04-17)

**Fix** Fix passworded releases not being included for a certain indexer.

**Note** Added logging to debug query generation fallback.

**Note** Added thank-you to newsgroup.ninja for sponsoring me.



### v2.17.5 (2020-04-05)

**Fix** Fix copy & paste error introduced with last version.



### v2.17.4 (2020-04-05)

**Fix** Min and max size were not filled on page load with a custom default category was configured.



### v2.17.3 (2020-04-01)

**Feature** Add option to always convert media IDs. This might make sense for indexers that only sometimes support a certain ID, i.e. don't have all results tagged with a certain ID but may have tagged them with others.



### v2.17.2 (2020-04-01)

**Fix** Fix database error when searching with disabled history.

**Fix** Don't show option how long to keep stats with disabled history.



### v2.17.1 (2020-03-31)

**Fix** When reading the jackett configuration update existing tracker configs instead of replacing them.

**Note** Enable query generation for internal searches by default.



### v2.17.0 (2020-03-30)

**Feature** Add option to read Jackett config and automatically add all configured trackers. Already configured trackers will be updated. Thanks for Davide Campagna for the tip.

**Feature** Add option to configure downloader to never send a category.

**Fix** Some time ago I implemented a feature that recognized OutOfMemory errors in the log which might've been not recognized by the user because the program automatically restarts after such a crash. Ironically this check caused OutOfMemory errors with huge log files...



### v2.16.5 (2020-03-23)

**Feature** Enable some more logging to debug slow server responses.



### v2.16.3 (2020-03-23)

**Feature** Fancy new graph for CPU usage per thread in the debug infos section. Enable the logging marker 'Performance' for the graph to show data. In this case NZBHydra will also log memory usage and any threads using more than 5% CPU. This might have an overhead on some systems so I don't recommend running it by default.

**Feature** Add option to create and log a thread dump directly from the GUI. You can also create a heap dump for me to analyze but this will only work with non-J9 JREs.

**Feature** Log more data in the debug report. If you're curious you can visit http://127.0.0.1:5076/actuator (or whatever your IP and port are) and take a look. There's a lot of data you could display in a dashboard.



### v2.16.2 (2020-03-22)

**Feature** Extend performance logging.



### v2.16.1 BETA (2020-03-15)

**Fix** Fix display of version history.



### v2.16.0 BETA (2020-03-15)

**Feature** Add an extra option for how long stats data is kept. Set this to 4 weeks or so. I've also updated the wiki's memory page to explain which settings impact the database size which is usually the reason for high memory usage.

**Note** I've reduced the default for how long search results are kept in the database to mitigate some memory issues with large databases. Only very few users should be affected by this negatively.

**Note** I've moved the settings for the history to the main config section.



### v2.15.2 BETA (2020-03-15)

**Feature** Increased the number of entries in the search history dropdown to 25.

**Feature** Added option to configure the number of results shown per page. Default is 100. Max is 500.

**Fix** Properly display full width of selected titles from the search autocomplete.

**Fix** Remove apostrophe (') from generated queries again. Seems like there is no right way to do this as some trackers return more results with and some without; but it also seems that more indexers prefer it to be removed. If you know a tracker / indexer that works better with apostrophes in the query please tell me and I will make an exclusion for them.



### v2.15.1 BETA (2020-03-14)

**Fix** Contents of the generic storage were not properly migrated.



### v2.15.0 BETA (2020-03-14)

**Feature** Option to disable history of searches and downloads.

**Feature** Option to configure folder for backups.

**Feature** Option to not send newznab categories for torznab indexers (trackers). See <a href="https://github.com/theotherp/nzbhydra2/issues/516"><a href="https://github.com/theotherp/nzbhydra2/issues/516">#516</a></a>.

**Note** Previously a couple of settings (Time of last backup, time of first start, latest news shown, etc.) were stored in the database. That meant they were lost when starting with a new database. I've moved the settings to the config file wherey they belong.

**Feature** Show a notification footer when an automatic update was installed.

**Fix** Don't crash py3 wrapper when trying to log unicode characters.

**Fix** Keep result selection when changing pages. (To be precise, the result selection was actually already kept but upon page change "selected" results' checkboxes would not be checked.)

**Fix** Fix download of results as ZIP (which apparently nobody uses as it seems to have been broken forever...).



### v2.14.2 (2020-03-09)

**Fix** Ensure passworded results are included for certain indexers when configured not to ignore them.

**Fix** Fix link to downloading help.



### v2.14.1 (2020-02-23)

**Fix** Fix failing startup of fresh instance on Linux. Thanks, hotio.



### v2.14.0 (2020-02-23)

**Feature** Allow setting a default category to be preselected.

**Feature** Add supported SSL ciphers to debug infos output.

**Feature** Update indexer presets.

**Fix** Fix errors in py3 wrapper.



### v2.13.14 (2020-02-19)

**Fix** Fix error in URL calculation, resulting in failing API downloads when other programs access Hydra via a reverse proxy with SSL.



### v2.13.13 (2020-02-17)

**Fix** Redirect system.out to log file for SSL debug infos even on windows



### v2.13.12 BETA (2020-02-15)

**Fix** Don't use value of X-Forwarded-For when recognizing secure IPs.

**Fix** Don't use search IDs in fallback queries. The indexer already returned 0 results for the last search and providing them may prevent the query from returning results.



### v2.13.11 BETA (2020-02-15)

**Fix** Fix invalid config created by v2.13.9.



### v2.13.10 BETA (2020-02-15)

**Fix** Fix error while saving config.



### v2.13.9 BETA (2020-02-15)

**Feature** Replace auth token implementation with auth header. You may define an header that provides a username and a range of IP addresses from which this header will be accepted. The user will automatically be logged in.



### v2.13.8 BETA (2020-02-15)

**Feature** Allow authorization via predefined OAuth2 / (X-)Authorization header. The token must be unique for each user in order to identify him.

**Fix** Improve matching of downloader history entries.

**Fix** Use dereferer for links in config help texts.

**Fix** Improve readability of error messages in dark and grey themes.



### v2.13.7 (2020-02-11)

**Fix** Further extend logging if logging marker 'HTTP Server' is selected. Don't hide local IP addresses in log. Replace other IP files with hashes to hide them but make them comparable.



### v2.13.6 (2020-02-09)

**Fix** Improve matching of hidden download entries from NZBGet history.



### v2.13.5 (2020-02-09)

**Feature** Extend logging if logging marker 'HTTP Server' is selected.



### v2.13.4 (2020-02-08)

**Fix** Improve wording of config description on how to apply newznab categories by pressing enter.

**Fix** Include hidden results from NZBGet history when checking download status. That way entries removed by *arr and other programs will be considered, too.



### v2.13.3 (2020-02-06)

**Fix** Fixed a very rare issue where a file stored in temp directory could not be read or deleted which prevented successful database migration.



### v2.13.2 (2020-02-02)

**Fix** Uniqueness score was not saved for torrent downloads.

**Fix** Apostrophes were removed from generated queries resulting in less results.



### v2.13.1 (2020-02-01)

**Fix** Don't verify hostnames for hosts for which to ignore SSL certificate checks.



### v2.13.0 BETA (2020-02-01)

**Note** I've removed the option to use the packaged cacerts file which will now always be loaded by default. A future version will allow to add custom certificates to the chain. Most likely this will not affect many users anyway.

**Fix** Fixed issue where SSL verification was not properly disabled for some hosts. Certificate checks are now also automatically disabled for local hosts.



### v2.12.8 BETA (2020-01-29)

**Fix** Same shit, different release. Thanks to reloxx13 for helping me reproduce this.



### v2.12.7 BETA (2020-01-29)

**Fix** Fix another issue with database migration. I'll switch to a different approach soon, this is too fragile.



### v2.12.6 BETA (2020-01-29)

**Fix** Fix issue with new installations not starting due to updated database library. So much for more stability...



### v2.12.5 BETA (2020-01-28)

**Fix** Update database library. Should have no effect on you except hopefully more stability.



### v2.12.4 (2020-01-27)

**Fix** Fix exception that occurs when an indexer's API limit was reached as reported by the indexer but Hydra can't find any of those hits in its database.



### v2.12.3 (2020-01-26)

**Fix** Updated included SSL certificates.

**Fix** Include beta releases in changelog when they have been released between the currently installed final version and the newest final version.



### v2.12.2 (2020-01-20)

**Fix** Made some improvements in the way certificates are loaded. This should hopefully improve connectivity with NZBGeek on systems where it previously failed (due to incorrect JDK installations).



### v2.12.1 BETA (2020-01-19)

**Fix** Fix error in indexer selection when indexers report their API hits but don't report the expiry timestamp.

**Fix** Caching results for external API didn't work with some combination of parameters.



### v2.12.0 BETA (2020-01-18)

**Feature** Show API and download limit related values in the indexer statuses page.

**Feature** If an indexer reports API and download limits and current hits in the response (as far as I know only nntmux does this) this will be stored and used to determine if the indexer's limits are reached. This will allow more precise results when any other programs (or you) happen to make API calls or downloads that Hydra is not aware of. As a fallback the logged API hits and downloads from the database are used (as before).



### v2.11.2 (2020-01-15)

**Fix** Fix SSL logging introduced in v2.11.1 when running in linux.



### v2.11.1 (2020-01-14)

**Feature** Added code to help debug SSL / certificate issues when connecting to indexers.

**Fix** Fix all versions in version history being displayed as beta.

**Fix** Handle unexpected response when checking caps better.



### v2.11.0 (2020-01-12)

**Feature** Restored old "Load all results" behavior. Now when enabled Hydra will display all already retrieved results from the cache. You still need to click "Load all" on the search results page to load all results available from indexers, resulting in more API hits. I've renamed the setting in the config to "Display all cached results".



### v2.10.13 BETA (2020-01-11)

**Feature** Provide wrapper file for Python 3. Would be nice if you could test it and let me know if it works.



### v2.10.12 BETA (2020-01-11)

**Feature** Add validation to category config that warns users when a category contains a newznab main category (like 2000) and a subcategory already covered by that (like 2020).

**Feature** Provide wrapper file for Python 3.

**Fix** Recognize error thrown when search IDs not supported by Animetosho.



### v2.10.11 BETA (2020-01-07)

**Fix** Allow users with access to stats to see the downloader bar. Prevent error message for the others.



### v2.10.10 BETA (2020-01-07)

**Fix** Add missing UI config entry for backup added in last update.



### v2.10.9 BETA (2020-01-06)

**Feature** Switched option for backup to an interval of days which allows you to have a finer control over when backups are created (e.g. more often if your system tends to crash...).



### v2.10.8 (2020-01-05)

**Feature** Added option to update to prereleases. If you enable this you will get 'beta' releases which I consider kinda stable but which contain bigger changes which might still break stuff. If you want to help with development please enable this and report any problems you encounter. Please note that any older instance older than v2.10.8 (this one) will always update to prereleases because they don't know the difference. Docker containers by popular maintainers will soon support prerelease tags (or already do so by now).



### v2.10.7 (2020-01-05)

**Note** Happy new year!

**Fix** Fix memory leak when using a proxy.



### v2.10.6 (2019-12-29)

**Fix** The last changes made a pretty big change in the searching behavior with the option 'Load all' enabled. I'm completely rolling that back until I have an idea how to get what I want without causing excessive search behavior.



### v2.10.5 (2019-12-29)

**Fix** Last udate (which reverted 2.10.3) was incomplete. Sorry, still drowsy from too much christmas food ;-)



### v2.10.4 (2019-12-28)

**Fix** Revert 'load all' change made with last version as it causes some search loops. Will need to take a closer look.



### v2.10.3 (2019-12-28)

**Fix** With the option to load all results enabled now all available results will actually be loaded.

**Note** I've removed the feature to migrate from v1 (to reduce the install size and memory usage a bit). It's still possible to migrate in older versions and then update to a current version.



### v2.10.2 (2019-12-04)

**Feature** Add option to log HTTP server requests and their response times. The log messages will be written to a file nzbhydra.serv.log and not contained in the debug infos. They might help debug some performance related problems.



### v2.10.1 (2019-12-01)

**Fix** Fix db error when trying to save downloaded NZB.



### v2.10.0 (2019-11-30)

**Fix** I've changed (fixed) the way indexers are queried when searches are being made. In essence this will fix paging, allowing Radarr/Sonarr to properly read NZBHydra's results over multiple pages. What does that mean for you? *arr will probably find more results when doing backlog searches and NZBHydra will do more indexer searches, resulting in increased API hits (but not more than if you had configured them directly in *arr). For more (technical) details see <a href="https://github.com/Sonarr/Sonarr/issues/3132">this GitHub issue</a>.

**Fix** Recognize indexers reporting -1 for api or download limit for "unlimited".

**Fix** Fixed a minor layout issue in the config.

**Fix** Make sure "Keep history for ... weeks" is either empty or set to a positive value.

**Fix** The download history didn't load properly when the option to delete old searches from the history was set.



### v2.9.5 (2019-11-23)

**Feature** I realised the indexer score is too complex to show in a chart and replaced it with a table, that shows more information. It will now contain the average uniqueness score, the number of unique downloads and the number of searches which resulted in a download and where an indexer was involved. 



### v2.9.4 (2019-11-21)

**Fix** Further improvements regarding uniqueness score.



### v2.9.3 (2019-11-20)

**Feature** Some indexers report their API and download limits in their XMLs. NZBHydra will detect that when the indexer's caps are checked and will automatically fill out the config accordingly (keeping already set values as they are).



### v2.9.2 (2019-11-17)

**Fix** Actually show version dates in the updates page...



### v2.9.1 (2019-11-17)

**Fix** Further adjustment to uniqueness score.



### v2.9.0 (2019-11-17)

**Feature** I've updated the indexer uniqueness score calculation so that indexers which are often involved in searches get a higher score than those rarely involved. I also found a bug in the way the data was stored to the database so the old values will be removed.

**Feature** The changelog now contains release dates along with the version.

**Feature** Added option to disable update banner when running docker.



### v2.8.4 (2019-11-14)

**Fix** Cached torznab results were returned as wrong XML. Also cached torznab and newznab queries could conflict.



### v2.8.3 (2019-11-14)

**Fix** Improve logging and handling of torznab/newznab XML transformation.



### v2.8.2 (2019-11-13)

**Feature** Support for pourcesoir.in, a french indexer. Their dev approached me with an idea on how to work around laws forbidding hosting NZB files. The indexer provides a certain text for each result using which you will find the result using a raw search engine like binsearch. NZBHydra will display a search icon in the search results GUI via which you can search for the result on Binsearch. I'll be honest, I'm not sure how viable that approach is, but I'm open to new ideas.

**Fix** Fix pagination display error with.



### v2.8.1 (2019-11-11)

**Feature** Allow to define sorting for the search results via URL parameters. Use &sortby=<column> and, optionally, &sortdirection=asc or &sortdirection=desc. This will take preference to the sorting settings saved in a cookie but not overwrite them.



### v2.8.0 (2019-11-08)

**Fix** Hydra will use proper HTTP status codes when NZB download fails to signal that an indexer's API limit is reached. This will be recognized by *arr, which will skip the release and try another one. This will also prevent *arr from disabling NZBHydra in such cases.

**Fix** Fix minor issue in indexer uniqueness score calculation.



### v2.7.7 (2019-11-04)

**Fix** Indexer uniqueness score had wrong axis labels in the stats page.



### v2.7.6 (2019-11-04)

**Feature** Restore the indexer uniqueness score introduced with 2.7.0 and then rolled back due to database migration problems. The database is now restored on startup which should prevent any migration errors. The startup will take a while for this update.



### v2.7.5 (2019-10-30)

**Fix** Fix 'You're not allowed...' error caused by the fix in 2.7.4... :-/



### v2.7.4 (2019-10-29)

**Fix** Fix 'You're not allowed...' error related to security cookie. Thanks to /u/routhinator for the hint.



### v2.7.3 (2019-10-27)

**Feature** Added option to configure cover width in search results.

**Fix** TMDB capabilities were not correctly checked.

**Note** I've added instructions to send one-time donations via PayPal and recurring donations via Github Sponsors.



### v2.7.2 (2019-10-06)

**Fix** I had to revert the changes from 2.7.0 because for some reason some databases could not be migrated. I'll need to take a closer look first, sorry.



### v2.7.1 (2019-10-06)

**Fix** Hopefully fix a problem which might prevent a successful database migration for some instances.



### v2.7.0 (2019-10-06)

**Feature** I've added a new statistics value called "Indexer result uniqueness score" (which is is a mouthful, if you have a better name please let me know). This score attempts to answer the question: Which indexer should I keep and which can I let go? See <a href="https://github.com/theotherp/nzbhydra2/wiki/Indexer-results-uniqueness-score">the wiki for more information</a>. The score will only work for new downloads.



### v2.6.18 (2019-09-29)

**Feature** Add global cache time config parameter



### v2.6.17 (2019-09-07)

**Feature** Allow indexers to be used only for API update queries

**Feature** Allow regular expressions to be used in the search results title filter



### v2.6.16 (2019-09-05)

**Fix** Fix problems with special characters when using autocomplete



### v2.6.15 (2019-09-04)

**Fix** Fix form auth and remember-me cookies



### v2.6.14 (2019-08-12)

**Fix** Minor changes



### v2.6.13 (2019-08-12)

**Fix** Hopefully fix error with CookieTheftException introduced with v2.6.12



### v2.6.12 (2019-08-04)

**Feature** Allow limiting the indexers to be used via API. Use "&indexers=<name1>,<name2>".

**Fix** Reduce how long sessions are kept open, possible reducing memory usage in some cases



### v2.6.11 (2019-06-09)

**Fix** Improve handling and performance of wildcards for removal of trailing words

**Fix** Added option to define how long Hydra will try to compress the database file when shutting down. With big databases shutting down may take up to 15 seconds by default. I'm still working on analyzing why some databases grow very large. Until I've found a way to prevent the root cause this option may help a bit but it will still require Hydra to shut down (or restart)



### v2.6.10 (2019-05-21)

**Fix** Changing result selection using "Invert selection" and "Select/deselect all" wasn't properly registered, making mass download buttons unusable

**Fix** Error on startup on headless windows server



### v2.6.9 (2019-05-17)

**Fix** Remove trailing didn't work with words containing "s"... How do you explain stuff to that to non-programmers...

**Fix** USe localhost:8080 as preset sabNZBd URL



### v2.6.8 (2019-05-16)

**Fix** IMDB link in search history was invalid



### v2.6.7 (2019-05-15)

**Fix** Hopefully fix corruption of nzbhydra.yml when machine crashes (or user switches off power deliberately -.-)



### v2.6.6 (2019-05-14)

**Fix** Fix NoClassDefFoundError (only occurred with HTTP logging marker enabled)



### v2.6.5 (2019-05-14)

**Fix** Fix shift-click for selecting multiple results.



### v2.6.4 (2019-05-14)

**Fix** Searches will always use the IDs provided in API calls and not replace them by different IDs provided by IMDB or TVMaze. In very few instances TVMaze had wrong IDs mapped which resulted in wrong searches.

**Fix** Entering domains to bypass when using proxy didn't work.

**Fix** Selecting multiple results in the same title group was not accepted.



### v2.6.3 (2019-05-13)

**Feature** Extended logging for download status updates.

**Feature** Allow wildcards in "Remove trailing..."

**Fix** Disable HSTS security header



### v2.6.2 (2019-05-05)

**Fix** The warning that the wrapper is outdated will be also displayed in the updates section. You can also choose to be reminded again.

**Fix** Update link to Font Awesome in downloader config to the version actually supported.



### v2.6.1 (2019-05-02)

**Feature** Allow indexers to be enabled for all searches but API update searches, i.e. those periodically done by Sonarr and others to get the latest releases.

**Fix** Correctly report torznab caps (taking into regard only torznab indexers). Also disregard any disabled indexers or those not enabled for API searches and include IDs convertible to any of the supported IDs.



### v2.6.0 (2019-05-01)

**Feature** Warn when using config that violates indexer rules and that will result in your API account being disabled.

**Feature** Support IMDB IDs for TV search. This seems to be supported by few indexers but by many trackers.

**Feature** Add option to ignore load limiting for internal searches.

**Feature** Sort indexers in config by state first, then score, then name.

**Fix** NZBHydra used to always report all ID types (e.g. IMDB IDs) in the caps to be supported. Now IDs will only be reported as supported if either at least one configured indexer supports it or query generation is enabled.

**Fix** Prevent log file download from accessing files outside data folder.

**Fix** Parse indexer results with provided passwords correctly (although they don't follow the spec...).



### v2.5.9 (2019-04-27)

**Fix** I used a discord invitation link that expires after one day. Use this one: [https://discord.gg/uh9W3rd](https://discord.gg/uh9W3rd).



### v2.5.8 (2019-04-27)

**Feature** Recognize when an outdated wrapper is being used and ask the user to update it manually.

**Fix** Don't complain about mixed newznab and torznab results when adding Anime Tosho.

**Fix** Removed nzbs.org from the presets :-( RIP



### v2.5.7 (2019-04-27)

**Feature** Attempt to automatically detect certain problems and inform the user (admin) about it. For now this will only detect OutOfMemory errors which cannot be properly handled when they occur.

**Fix** Disable the grouping of TV results by episode when searching for a specific episode. Also show information about the grouping the first time it is used.

**Note** The python wrapper nzbhydra2wrapper.py which is the main entry point for the program is now included in the linux release. If you start Hydra using that python file it will be updated automatically although changes will only take effect after the next restart of the main process.

**Note** I was asked for a discord channel. This is it: [https://discord.gg/uh9W3rd](https://discord.gg/uh9W3rd). I can't promise I'll be the regularly but feel free to join. Some users there and on reddit are always willing to help (thanks, guys!).



### v2.5.6 (2019-04-18)

**Fix** Provide a (better) error message when clicking the infos for a show with TVRage ID for which no infos could be found.



### v2.5.5 (2019-04-17)

**Feature** Option to log/display hosts instead of IP addresses. I haven't found a proper way of testing this so let me know if it works ;-)



### v2.5.4 (2019-04-16)

**Fix** Allow empty movie searches for NZBPlanet which should result in covers being shown.



### v2.5.3 (2019-04-16)

**Fix** Update of downloader status failed with newsbin (which claims to be compatible with the sabnzbd API).



### v2.5.2 (2019-04-15)

**Fix** Minor downloader status bar related fixes.



### v2.5.1 (2019-04-14)

**Feature** Display status of configured downloader on the bottom of the page. This can be disabled in the downloading config. If multiple downloaders are configured the first one is used.

**Fix** Toggling the grouping of TV episodes or the display of TV/movie covers will take effect without having to reload the search.



### v2.4.4 (2019-04-12)

**Feature** Reduced font size across the board to fit more results / buttons / whatever on the page. Let me know if it's too tiny :-)

**Fix** Add 6box and NZBPlanet to list of indexers which do not support TV or movie searches without identifiers.



### v2.4.3 (2019-04-10)

**Fix** Make sure that 100 rows are shown when grouping results (either by season/episode or by title).

**Fix** Passwords for users were not properly migrated from v1.



### v2.4.2 (2019-04-10)

**Fix** As is tradition every feature release (2.4.0) is followed by a couple of bug fix releases... The tv episode sorting should not throw any errors now and actually work properly :-)



### v2.4.1 (2019-04-10)

**Fix** Daily episodes (like 04/08) were not parsed correctly, resulting in an error (see 2.4.0 feature).



### v2.4.0 (2019-04-09)

**Feature** When searching in the TV categories in the GUI by default the results will be grouped by season & episode instead of by title. This should make it easier to select one result for every episode which is usually what you want. This behavior can be switched off in the display options (do a new search after the switch).

**Fix** Minor improvements to colors in bright theme.



### v2.3.22 (2019-04-04)

**Feature** Logging marker to log HTTPS related stuff on debug level.

**Fix** Removed an SSL related parameter from the wrapper. I already did this months ago but forgot to update the binary for linux. So if you have problems with SSL and are running Hydra on linux (not in docker) you might want to update the binary. This needs to be done manually.



### v2.3.21 (2019-03-31)

**Feature** Option to send the mapped category name to downloaders.

**Fix** /api/stats/indexers endpoint was accessible without authorization.

**Fix** Show unit for average response times in stats (ms).



### v2.3.20 (2019-03-21)

**Fix** Revert revert because, as it turns out, it wasn't the libary at fault but the new version just failed to read a file already corrupted.



### v2.3.19 (2019-03-20)

**Fix** Revert update of database library as it caused errors on startup in some issues.



### v2.3.18 (2019-03-18)

**Fix** Not all API keys were anonymized when creating the debug infos.



### v2.3.17 (2019-03-17)

**Feature** Binsearch is knowing for returning a 503 error every now and then. In that case Hydra will retry the search up to two times.

**Fix** An indexer not selected due to load limiting was displayed as being disabled in the GUI.

**Fix** Reduce frequency of config file being written.



### v2.3.16 (2019-03-14)

**Fix** Add database index to improve loading of search history on initial page load.

**Fix** Try to prevent config file from being corrupted.



### v2.3.15 (2019-02-16)

**Note** I need to make something clear: If Hydra shows you 100 results on the GUI and says that x results are not yet loaded then that means that some results you're looking for may be missing. You will always only get the newest 100 results from any indexer at first. Even if you sort by name then other results which should be somewhere in that list may be 'hidden' because they were not yet retrieved from the indexer.

**Fix** Delay writing of config file so that not too many concurrent writes occur. This should hopefully reduce the risk of file corruption.



### v2.3.14 (2019-02-15)

**Fix** Change how SNI verification is disabled so that nzbgeek.info should work with Java 10+.

**Fix** Fix NZBIndex parsing. Thanks to BenoitCharret.



### v2.3.13 (2019-02-12)

**Feature** Improve HTTP debug logging

**Fix** Revert some more SSL related changes. If you still have problems connecting to indexer please manually update the binaries. Unfortunately the update process can't do that.



### v2.3.12 (2019-02-10)

**Fix** I don't know if I should laugh or cry, but the last version actually made matters worse as 2.3.11 is unable to connect to GitHub (among others) which disables the built in update function. So if you read this and don't run docker, you'll have to update manually.



### v2.3.11 (2019-02-10)

**Fix** Cautiously optimistic that *some* SSL issues have been solved... ;-)

**Fix** When implementing the display of covers I managed to mistakenly think that posters and covers are the same. Actually the poster in this context is the uploader but my code used the poster (username) as cover URL. If you've disabled the display of 'posters' in the search results you'll have to disable it again.



### v2.3.10 (2019-02-09)

**Fix** Fix another issue with SSL. I should probably pause development until I'm fit of mind enough to do this properly...



### v2.3.9 (2019-02-09)

**Fix** Revert SSL changes made in 2.3.7 as Hydra didn't start for some users. I give up.



### v2.3.8 (2019-02-09)

**Fix** Updated executable to provide a java flag which should fix SSL related problems introduced with 2.3.7. If you're not running Hydra inside a container you may need to manually update the binary (nzbhydra*.exe or just nzbhydra on linux)



### v2.3.7 (2019-02-09)

**Fix** Changed the way SSL certificates are checked. Connection to indexers like NZBGeek or althub should now work as expected. Removed the option 'Disable SNI'.

**Fix** Count API hits used for connection and caps checks when calculating hit limits.

**Fix** When results are sorted by title the title groups are now sorted by indexer score instead of age, meaning results from the indexer with the highest score are shown when the title group is collapsed.



### v2.3.6 (2019-02-06)

**Fix** The audio category was preconfigured to require both mp3 and flac in the results which doesn't make any sense. You might want to remove them in your category config.

**Fix** Old downloads were not removed from history even if the option to only keep them for a certain time was set.

**Fix** Check cover/poster URLs provided by indexers to catch some invalid URLs.



### v2.3.5 (2019-02-05)

**Feature** Show posters for movie results. Can be toggled in the display options.



### v2.3.4 (2019-01-31)

**Fix** Move cancel button in dialog shown while searching because you're all too slow to click it.

**Fix** Prevent database trace file becoming too large

**Fix** Keep less gclog files in the log folder



### v2.3.3 (2019-01-28)

**Fix** Connection to hosts like 'sabnzd' would fail



### v2.3.2 (2019-01-27)

**Fix** 2.3.1 didn't start for users updating from 2.2.5 to 2.3.1. Fuck this shit



### v2.3.1 (2019-01-27)

**Fix** 2.2.5 unfortunately may have caused database corruption in some cases. Hopefully no more... The fix may need some time the first time this new version is started.



### v2.3.0 (2019-01-27)

**Feature** Java 11 is now supported. This required an update of the internal framework which might have some unforseen side effects (bugs), especially regarding authentification and handling of reverse proxies. Let me know if something doesn't work as expected.

**Feature** Rename searching option 'Ignore temporarily disabled' to 'Ignore temporary errors'. If enabled indexers will not be temporarily disabled at all if a recoverable error occurs.

**Fix** Opening magnet links under Windows 7 doesn't require administrator rights anymore.



### v2.2.5 (2019-01-26)

**Fix** In some cases (with really big databases) the check of the API hit limit could take very long. This was hopefully improved. Migration to this version might take a bit for such instances.



### v2.2.4 (2019-01-26)

**Feature** Add indexer specific limit to caps check. Background: RARBG only allows one request every two seconds so the caps check, which until now used two concurrent threads and a delay of 1 second, would result in errors. The limits are hard coded. Hydra will not attempt to do any rate limiting for regular search requests.



### v2.2.3 (2019-01-26)

**Feature** Include database metadata in debug infos



### v2.2.2 (2019-01-26)

**Feature** Minor improvements to performance logging



### v2.2.1 (2019-01-21)

**Feature** Improve logging of unparseable indexer responses



### v2.2.0 (2019-01-02)

**Note** This release brings some major changes regarding categories and the handling of newznab categories. Please let me know if it breaks anything or has unexpected side effects (or if you love what I've done ;-))

**Feature** Allow combinations of newznab categories which must all be found in a search result for that category to be applied. For example 4090&11000 will only match items with both 4090 and 11000. This should allow for even finer category tuning with trackers accessed via Jackett.

**Feature** Replace newznab categories incoming API searches with newznab categories of mapped category. For example when you have 2040,2050 configured for Movies HD and a search comes in using 2040 then indexers will be queried using 2040,2050. Until now only the supplied category was used (2040 in the example). This should result in more results to be found and so far I can't tell if it will return just better results or more crap. You can disable this with the 'Transform newznab categories' setting in the searching config.

**Feature** Related to above: The categories on the caps page are created from the configured categories. To keep this clean only one newznab category will be used for every category (e.g. Movies HD using 2040,2050 will only be included once with 2040 as ID.

**Fix** Use dereferer for NZB details site



### v2.1.7 (2018-12-30)

**Fix** Fix/improve category mapping introduced in 2.1.6. Use custom newznab categories if none from the predefined range are provided.



### v2.1.6 (2018-12-30)

**Fix** When uploading a backup file the UI didn't update to inform the user about the progress after the file was uploaded.

**Fix** Improve category mapping for (torznab) indexers. Some use custom newznab category numbers (>9999) which could not be properly mapped to preconfigured categories.



### v2.1.5 (2018-12-29)

**Fix** Improve handling of movie and tv searches with some indexers (see v2.0.23). I just wish all indexers could work the same... :-/

**Fix** Prevent indexers without caps from being caps checked (NZBIndex, Binsearch)

**Fix** Improve wording indexer state when disabled by the system due to an error from which it cannot recover automatically



### v2.1.4 (2018-12-28)

**Feature** Allow retrieval of history and stats via API. See https://github.com/theotherp/nzbhydra2/wiki/External-API,-RSS-and-cached-queries

**Fix** Repeat of searches from history sometimes used wrong parameters

**Fix** Added nzbs.org to list of indexers unable to process type searches without IDs



### v2.1.3 (2018-12-27)

**Fix** Removed dead indexers from presets

**Fix** Prevent exception related to duplicate TV infos in database



### v2.1.2 (2018-12-18)

**Fix** Indexer added as newznab indexer even when selected as torznab in the config GUI



### v2.1.1 (2018-12-18)

**Fix** Validate config to prevent indexers with duplicate names

**Fix** Validate config to prevent torznab indexers being added as newznab indexer and vice versa



### v2.1.0 (2018-12-15)

**Fix** Search query was not built properly when conversion of search IDs did not provide any IDs usable by an indexer

**Feature** Support API caps in JSON



### v2.0.24 (2018-12-14)

**Note** Added NZBGeek to the list mentioned in v2.0.23. Thanks to the user letting me know about it.



### v2.0.23 (2018-12-11)

**Note** Previously when an API call with search type 'movie' or 'tvsearch' was made without any identifiers or category I would call indexers with search type 'search' instead because some indexers don't like that. This causes some other problems so I've reverted that behavior except for a certain list of indexers. I have hardcoded list of indexers for which the switch will be done. I'm not sure which indexers actually behave that way. So if you find an indexer where browsing the movie or TV releases (e.g. using NZB360) will return a lot of crap please let me know so I can add the indexer to the list.

**Note** I've changed the java runtime that is used in the docker container maintained by me (although I actually don't want to really support that...). In my tests it nearly halved memory usage in some scenarios (199MB compared to 380MB). If this proves to be stable I'll recommend the other maintainers to use this as well.



### v2.0.22 (2018-12-09)

**Fix** Upload of large ZIP files for restoration was disabled



### v2.0.21 (2018-12-09)

**Feature** Some users have reported corrupted config files. I can't explain how that could ever happen but I've added code that tries to recognize this on startuppu and attempts to repair it automatically

**Fix** New instances were not properly initialized, in some instances resulting in a crash on startup. Sorry about that



### v2.0.20 (2018-12-08)

**Feature** Make sure existing configuration or database is not loaded by an older version of a program than it was created with



### v2.0.19 (2018-12-08)

**Fix** Restoration from uploaded backup file wouldn't work



### v2.0.18 (2018-12-05)

**Fix** Details link was hidden even if not restricted by auth config

**Fix** Redirects to torrent magnet links are now recognized and properly handled

**Fix** Downloads of NZBs with spaces in the filename are now properly handled

**Fix** Suffix NZBs sent to sabnzbd with .nzb to increase compatibility with newsbin



### v2.0.17 (2018-11-22)

**Feature** Automatic update. This feature has been requested for ages. Ironically, now that I rarely release new versions I've finally implemented it. It's opt-in for now even though the update process has been really stable for a while. Now that the startup is faster Hydra shouldn't be unavailable during the update process for more than 20 seconds or so. Any tools calling during that time should recover fine.

**Fix** Make sure to load resources from TVMaze using HTTPS

**Fix** Handle (invalid) spaces in URLs



### v2.0.16 (2018-11-21)

**Fix** Size tag was not forwarded from torznab results



### v2.0.15 (2018-11-02)

**Fix** ID lookup for TV shows didn't always work



### v2.0.14 (2018-11-02)

**Note** The URL base has to start with a / from now on. Configs without URL base will be migrated

**Fix** ID based TV search from GUI would sometimes ignore ID



### v2.0.13 (2018-10-26)

**Feature** Warn when changing the host to an invalid IP

**Fix** api.althub.co.za should hopefully actually work now



### v2.0.12 (2018-10-24)

**Fix** SSL error when accessing althub from docker. Should be fixed with the setting to use the packaged cacerts file enabled

**Fix** Detection and handling of required restart after changing config was broken



### v2.0.11 (2018-10-23)

**Feature** Allow to disable SSL verification only for certain hosts

**Feature** Warn when host is changed from 0.0.0.0 and run in docker. This seems to cause some problems



### v2.0.10 (2018-10-20)

**Fix** Sometimes search IDs would be used even if the indexer wasn't configured to use them, resulting in failing searches



### v2.0.9 (2018-10-06)

**Fix** Caps check with Jackett indexers wouldn't complete properly due to a change in their code



### v2.0.8 (2018-10-01)

**Fix** Adapt database to store long torrent magnet links



### v2.0.7 (2018-09-28)

**Fix** Sabnzbd API key was not migrated



### v2.0.6 (2018-09-26)

**Fix** Torznab queries were limited to 100 results. I've removed the limit altogether. As torznab doesn't require or support paging there's no reason for a request limit



### v2.0.5 (2018-09-14)

**Fix** Adding to downloader via result button would always show failed (introduced with 2.0.3)



### v2.0.4 (2018-09-13)

**Fix** Improved feedback when adding NZBs to downloader failed



### v2.0.3 (2018-09-05)

**Fix** In some cases an incorrect NZB URL was used for downloads

**Fix** Saving the config would sometimes show confusing or wrong warnings

**Fix** Restoring from web UI had no effect

**Fix** Category mapping would sometimes not work for incoming searches



### v2.0.2 (2018-08-20)

**Fix** Minor stability improvements



### v2.0.1 (2018-08-19)

**Fix** New installations would generate a faulty default configuration, resulting in failed searches



### v2.0.0 (2018-08-18)

**Feature** NZBHydra 2 can now run with Java 8, 9 or 10. It shouldn't matter much which version you use as long as it's up to date. If you want to use 9 or 10 you'll need to manually update the wrapper (i.e. the executable(s) in the main folder)

**Feature** Reduced startup time. My instance starts in 8 seconds instead of 22 but YRMV

**Feature** I updated the underlying libraries and main framework. This doesn't change much for you except that NZBHydra 2 is a bit more future proof and may have some new bugs :-)

**Feature** Added an option to keep the history (searches, downloads, stats) only for a certain time (see Searching options). This may reduce the database size and stats calculation time and may improve performance a bit.

**Fix** Hydra will correctly recognize if run in the windows program files folder

**Fix** When shutting down or restarting Hydra will try to defrag the database file. In some cases this should drastically reduce the database size. It may grow again but for now I don't have a better fix than restarting the instance...

**Fix** Remove multiple trailing words from titles if found



### v1.5.2 (2018-07-31)

**Fix** Adding new categories resulted in an exception

**Note** Increased the default XMX value to 256



### v1.5.1 (2018-06-11)

**Fix** Adding of downloaders to config was broken with last version



### v1.5.0 (2018-06-10)

**Feature** Redesigned the button to add new indexers. Inspired by Sonarr

**Feature** When a torrent black hole is configured magnet links will be saved as files there. Let me know if you need a switch to disable that. Thanks to wh0cares

**Fix** Config validation was not executed properly, sometimes allowing invalid values or even preventing the config from being changed

**Note** Added a small note to the readme that "linux" releases mean any platform but windows. Renaming the releases would break updates for running instances



### v1.4.18 (2018-05-22)

**Fix** Previous version was missing readme.md which resulted in broken updates



### v1.4.16 (2018-05-22)

**Fix** Small error in API? help from last version



### v1.4.15 (2018-05-22)

**Feature** Support animetosho (both newznab and torznab)

**Feature** Add small 'API?' button in config to display newznab and torznab endpoints and the api key



### v1.4.14 (2018-05-21)

**Fix** Error with TMDB IDs introduced with last version

**Note** In some cases long running instances of Hydra use a lot of CPU when they should be idle. I've made some changes which should reduce the problem to a degree. Please let me know at https://github.com/theotherp/nzbhydra2/issues/96 if you have similar problems or, even better, if they've gone away with this version



### v1.4.13 (2018-05-12)

**Fix** Conversion of IMDB to TMDB ID failed with missing tt prefix



### v1.4.12 (2018-05-05)

**Fix** Prevent database error when ignoring too many updates...



### v1.4.11 (2018-05-05)

**Fix** Prevent rare database error when converting between movie IDs

**Fix** Prevent API keys from leaking in debug infos ZIP when included in last error property



### v1.4.10 (2018-05-05)

**Feature** Option to disable download status updates. *Might* help in some rare cases where CPU usage is high when NZBHydra2 is supposed to idle



### v1.4.9 (2018-03-18)

**Fix** Log levels for console and file were not honored properly.



### v1.4.8 (2018-03-17)

**Note** Updated the wrapper to create a memory dump file if the main process crashes when it's out of memory. As before you need to update the wrapper manually (except when you use docker and don't use the internal update mechanism). This is not strictly necessary but will improve chances of me debugging memory problems.



### v1.4.7 (2018-03-14)

**Fix** Bug in internal logic would throw exception and cause indexers to be disabled for no reason

**Fix** API hit limit reached on omg would disable indexer permanently

**Fix** Indexer config state would change when switching config tabs

**Fix** Indexer priority field was not displayed in config



### v1.4.6 (2018-03-08)

**Feature** Prepend words in the results filter box with ! to exclude them

**Fix** Shift-click for selecting multiple results in a row didn't work on firefox



### v1.4.5 (2018-03-05)

**Fix** Improve caps check for some results using a TV show's initialism instead of the full name in the title



### v1.4.4 (2018-02-27)

**Fix** Handle LL searches better that request a general category and a subcategory (e.g. 7000,7020)



### v1.4.3 (2018-02-23)

**Fix** Migration failed because of missing datatabase table



### v1.4.2 (2018-02-17)

**Fix** Allow configuration of basic auth credentials for jackett



### v1.4.1 (2018-02-13)

**Fix** Indexers with incomplete config were shown in selection list but not actually usable

**Fix** Some issues with indexers not beeing reenabled and some confusing messages being shown. The whole thing with indexers being disabled after errors is still a bit wonky

**Fix** Some potential memory leaks



### v1.4.0 (2018-02-10)

**Feature** Rewrote the display of indexer statuses. An indexer's status is now displayed in the indexer config section (where you would probably expect it). The 'Enabled' switch was extended and now will show one of the states 'Enabled', 'Temporarily disabled', 'Permanently disabled' or 'User disabled' and an explanation. THe Indexer statuses view does still show alle the indexers' statuses but is less cluttered

**Feature** Show search results filter box in table header because some users didn't find the filter icons

**Fix** Prevent weird 'Unexpected error in hydra code. Sorry...'



### v1.3.3 (2018-02-08)

**Feature** Improve conversion of newznab categories to internal categories

**Fix** Exception in migration when providing no database file even when migration of database was requested

**Feature** Allow loading of UI files from local folder to allow proper development of UI



### v1.3.2 (2018-02-05)

**Fix** Settings file was sometimes corrupted (wrong charset) and could not be loaded anymore

**Fix** Delete error column in indexer status page when indexer is reenabled

**Fix** Button to browse file system for selecting torrent folder would fail on some systems (e.g. docker)



### v1.3.1 (2018-02-04)

**Feature** Display serious errors on windows in message box

**Fix** Hopefully reduced chance of empty config files being written

**Fix** Handle duplicate results from indexers better (should rarely happen)

**Note** NZBHydra will recognize if it's running on windows and in folder like c:\program files or c:\program files (x86) and refuse to start. Those folders have special read/write rights which might cause some problems. I recommend putting any programs that are not installed by a setup in a "regular" folder



### v1.3.0 (2018-02-03)

**Feature** Experimental feature to use a packaged CA certs file. This probably doesn't concern you but it may solve some SSL related issues with some newer or different JREs

**Fix** Sort indexer download shares by share

**Fix** Made the migration process a tiny bit more robust wrt wrong input

**Fix** Display caps check button for indexers without API key (e.g. spotweb instances). Hide button and search type and ID fields for new indexer. The check is done automatically



### v1.2.6 (2018-02-02)

**Fix** Sabnzbd history could not be properly parsed, preventing download status updates



### v1.2.5 (2018-01-31)

**Fix** Completely fix spotweb support...



### v1.2.4 (2018-01-31)

**Fix** Help headphones parse Hydra's results

**Fix** Indexer connection check used empty API key parameter, preventing check to spotweb to work



### v1.2.3 (2018-01-30)

**Fix** Prevent session timeout



### v1.2.2 (2018-01-29)

**Note** I've added debug logging to the wrapper for better, well, debugging of problems related to updating. To enable debug logging create a file DEBUG in the data folder and restart the program. As before, any non-docker installations will need to update the wrapper files manually. I'm working on a better solution.

**Fix** Adding binsearch/NZBIndex/anizb would fail the connection check

**Fix** Periodic check of downloader status was not executed as expected, resulting in incomplete status NZB reports in the history

**Fix** Logger sometimes swallowed information when anonymizing data



### v1.2.1 (2018-01-27)

**Note** I've changed how some data is kept in the database. Deleting an indexer will remove it completely from the database, also deleting all related stats, search results and downloads. This might take a while on the next startup or whenever you delete an indexer with many related entries

**Feature** Option to delete backups after x weeks. 4 is the default

**Fix** Improve layout on mobile devices. Thanks nemchik

**Fix** Updated the wrapper to delete older JAR files which previously caused some trouble. Any existing installations will have to update this manually. Docker containers must be updated.



### v1.2.0 (2018-01-25)

**Feature** Send torrent magnet links to associated program

**Fix** Results without recognizable category were rejected



### v1.1.4 (2018-01-22)

**Fix** Hide torrent black hole buttons for magnet links

**Fix** Torrents were sometimes not correctly downloaded and would have extension .nzb



### v1.1.3 (2018-01-21)

**Fix** Fix NZB links not being constructed correctly. Sorry about that



### v1.1.2 (2018-01-21)

**Feature** Improved handling of XML generation for newznab/torznab API calls. Should improve compatibility with calling tools

**Feature** Hydra attempts to recognize if it's running inside docker. It will not allow you call the internal update mechanism from the main page. You may still call it from the Updates page but a warning will be shown. Let me know if this works

**Fix** The URL code change introduced with 1.1.0 might've caused some problems and should be fixed now

**Fix** Sending NZBs from the download history to downloaders didn't work. You'll have to manually choose a category because the original category isn't available in the download history anymore

**Fix** NZB filenames were not sanitized before being written to ZIP, resulting in an error

**Fix** Improved dialog during update installation (no more error messages when everything is fine, hopefully)

**Fix** Download history was not filterable by indexer

**Fix** SickBeard/-rage/Medusa did not find all relevant categories. I've changed the way Hydra reports itscategories to calling tools. It follows the <a href="http://newznab.readthedocs.io/en/latest/misc/api/#predefined-categories">predefined categories of the newznab standard</a>.



### v1.1.1 (2018-01-17)

**Fix** Fix results not being recognized by SickRage

**Fix** The URL code change introduced with 1.1.0 might've caused some problems and should be fixed now



### v1.1.0 (2018-01-15)

**Feature** Completely rewrote handling of scheme, port, host and context path. Should solve some issues and prevent others from happening where reverse proxies are involved. Also extended the <a href="https://github.com/theotherp/nzbhydra2/wiki/Exposing-Hydra-to-the-internet-and-using-reverse-proxies">Wiki</a>. There's no need to set an external URL anymore. Please report back if this causes any issues

**Note** I'll remove the option to send links to downloaders in one of the coming versions. Only upload of NZBs to downloaders will be supported. v2 is capable of handling it without issues and it allows for better control and upload status recognition



### v1.0.18 (2018-01-13)

**Fix** Remove test data left in by mistake



### v1.0.17 (2018-01-13)

**Feature** Don't require restart for change of log level

**Feature** Show status updates during update

**Fix** In some cases restarting resulted in shutdown. If you are affected by this you will to manually update the wrapper from this release

**Fix** In some cases duplicate detection would throw an exception

**Feature** Support JSON output for API searches



### v1.0.16 (2018-01-11)

**Fix** Make sure users don't enter an insane download limit value

**Fix** Fix forbidden regexes which might've let some results through

**Feature** Add option to disable CSRF protection and disable it by default



### v1.0.15 (2018-01-10)

**Feature** Pull NZB download status from configured downloaders instead of relying on extension scripts

**Feature** Add button to check caps for all/all incomplete (yellow) indexers

**Fix** Anonymize username:password pairs in URLs in logs

**Fix** Torznab results were returned wrong, preventing Hydra from being added to radarr



### v1.0.14 (2018-01-09)

**Fix** Gracefully shutdown when restarting or quitting while search requests are handled



### v1.0.13 (2018-01-09)

**Fix** NZBs proxied from indexers were returned with wrong / random seeming file name



### v1.0.12 (2018-01-07)

**Feature** Allow migrating only the config, skipping the database migration



### v1.0.11 (2018-01-07)

**Fix** Fix error in auth introduced in a previous version



### v1.0.10 (2018-01-07)

**Feature** Improve the logging for web exceptions (which are often swallowed which makes debugging harder)

**Fix** Name of the category would not update in the category dropdown box on the search page

**Fix** Allow searching without a query in the UI



### v1.0.9 (2018-01-07)

**Fix** Allow NZBHydra2 to be shown in an iFrame (e.g. organizr)



### v1.0.8 (2018-01-06)

**Fix** Increase lengths for columns which may contain very long texts (errors, queries)



### v1.0.7 (2018-01-06)

**Fix** Fix bug in wrapper that I introduced in last version. Oh well...



### v1.0.6 (2018-01-06)

**Note** Improve the way the host is determined. External URL should not need to be set when not using a reverse proxy

**Note** Remove PyYAML dependency from wrapper



### v1.0.5 (2018-01-06)

**Note** Make migration a bit more stable

**Note** Make sure wrapper is started from correct folder



### v1.0.4 (2018-01-06)

**Note** So many fixes



### v1.0.3 (2018-01-06)

**Note** So many fixes



### v1.0.2 (2018-01-06)

**Note** First public release. Welcome!

