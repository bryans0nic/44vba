// Best-effort GBA box art lookup, sourced from the libretro-thumbnails project
// (the same box art RetroArch uses). Everything here degrades silently to "no
// art" on any failure - offline, rate limited, no match, CORS blocked, etc -
// so a lookup failure never blocks loading or playing a game.

var BOXART_REPO = 'libretro-thumbnails/Nintendo_-_Game_Boy_Advance'
var BOXART_RAW_BASE = 'https://raw.githubusercontent.com/' + BOXART_REPO + '/master/Named_Boxarts/'
var BOXART_LIST_CACHE_KEY = 'gba-boxart-filelist-cache'
var BOXART_LIST_TTL_MS = 7 * 24 * 60 * 60 * 1000
var boxartFileListPromise = null

function fetchJSON(url) {
    return fetch(url).then(function (resp) {
        if (!resp.ok) {
            throw new Error('http ' + resp.status)
        }
        return resp.json()
    })
}

// Fetches (and caches in localStorage) the list of available box art filenames.
// Two-step lookup: find the "Named_Boxarts" subtree, then list just that
// folder, so we don't pull down the much larger Named_Snaps/Named_Titles trees.
function getBoxartFileList() {
    if (boxartFileListPromise) {
        return boxartFileListPromise
    }
    boxartFileListPromise = (function () {
        try {
            var cached = JSON.parse(localStorage.getItem(BOXART_LIST_CACHE_KEY) || 'null')
            if (cached && (Date.now() - cached.time) < BOXART_LIST_TTL_MS) {
                return Promise.resolve(cached.files)
            }
        } catch (e) { }
        return fetchJSON('https://api.github.com/repos/' + BOXART_REPO + '/git/trees/master')
            .then(function (rootTree) {
                var entry = (rootTree.tree || []).filter(function (e) {
                    return e.path == 'Named_Boxarts' && e.type == 'tree'
                })[0]
                if (!entry) {
                    throw new Error('Named_Boxarts folder not found')
                }
                return fetchJSON('https://api.github.com/repos/' + BOXART_REPO + '/git/trees/' + entry.sha)
            })
            .then(function (subTree) {
                var files = (subTree.tree || [])
                    .filter(function (e) { return e.type == 'blob' && /\.png$/i.test(e.path) })
                    .map(function (e) { return e.path })
                try {
                    localStorage.setItem(BOXART_LIST_CACHE_KEY, JSON.stringify({ time: Date.now(), files: files }))
                } catch (e) { }
                return files
            })
            .catch(function (err) {
                console.log('boxart file list fetch failed', err)
                return []
            })
    })()
    return boxartFileListPromise
}

function boxartNormalize(s) {
    return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

// GBA ROM headers store a 12-byte title at 0xA0, which is usually just a
// truncated prefix of the real title (e.g. "POKEMON EMER" for
// "Pokemon - Emerald Version").
function extractInternalTitle(u8) {
    var title = ''
    for (var i = 0xA0; i < 0xAC; i++) {
        var c = u8[i]
        if (!c) {
            break
        }
        title += String.fromCharCode(c)
    }
    return title.trim()
}

function findBestBoxartMatch(internalTitle, files) {
    var needle = boxartNormalize(internalTitle)
    if (needle.length < 3) {
        return null
    }
    var best = null
    var bestScore = 0
    for (var i = 0; i < files.length; i++) {
        var haystack = boxartNormalize(files[i].replace(/\.png$/i, ''))
        var idx = haystack.indexOf(needle)
        if (idx < 0) {
            continue
        }
        var score = needle.length / haystack.length
        if (idx === 0) {
            score += 1 // internal titles are prefixes of the real title, prefer those
        }
        if (score > bestScore) {
            bestScore = score
            best = files[i]
        }
    }
    return best
}

// cb(url) is called with a raw.githubusercontent.com URL on a match, or null.
function resolveBoxArt(u8, cb) {
    var internalTitle = extractInternalTitle(u8)
    if (internalTitle.length < 3) {
        cb(null)
        return
    }
    getBoxartFileList().then(function (files) {
        var match = findBestBoxartMatch(internalTitle, files)
        cb(match ? (BOXART_RAW_BASE + encodeURIComponent(match)) : null)
    })
}
