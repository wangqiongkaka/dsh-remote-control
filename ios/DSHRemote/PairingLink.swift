import Foundation

/// The DSH Web origin a desktop pairing link opens, or nil unless the link has the exact shape
/// the pairing proxy admits: `https://host[:port]/?pair=<token>` and nothing else. The link is
/// loaded unchanged; only this origin is kept, never the token.
func pairingOrigin(_ text: String) -> URL? {
  guard let link = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
        let parts = URLComponents(url: link, resolvingAgainstBaseURL: false),
        parts.scheme == "https", parts.host?.isEmpty == false,
        parts.user == nil, parts.password == nil, parts.fragment == nil, parts.path == "/",
        let query = parts.queryItems, query.count == 1, query[0].name == "pair", query[0].value?.isEmpty == false
  else { return nil }
  return URL(string: "/", relativeTo: link)?.absoluteURL
}

/// A computer's DSH Web origin as `https://host[:port]/`, or nil for anything that is not a bare HTTPS origin.
/// Origins come from the page and from notification links, so nothing else may become a place to load.
func machineOrigin(_ text: String) -> URL? {
  guard let parts = URLComponents(string: text), parts.scheme == "https", parts.host?.isEmpty == false,
        parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
        parts.path == "" || parts.path == "/"
  else { return nil }
  var origin = URLComponents()
  origin.scheme = "https"
  origin.host = parts.host
  origin.port = parts.port == 443 ? nil : parts.port
  origin.path = "/"
  return origin.url
}

/// The Session id in a notification link `dshremote://session/<id>[?origin=<computer>]`, or nil for anything
/// else. Any app can open the scheme, so only plain id characters reach the page.
func sessionLinkId(_ url: URL) -> String? {
  guard url.scheme == "dshremote", url.host == "session", url.fragment == nil,
        url.query == nil || sessionLinkOrigin(url) != nil else { return nil }
  let id = String(url.path.dropFirst())
  return id.count <= 200 && id.range(of: "^[A-Za-z0-9._:-]+$", options: .regularExpression) != nil ? id : nil
}

/// The computer a notification link names (`?origin=` and nothing else), or nil.
func sessionLinkOrigin(_ url: URL) -> URL? {
  guard let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems, query.count == 1,
        query[0].name == "origin", let value = query[0].value else { return nil }
  return machineOrigin(value)
}

/// Same scheme, host and port: a navigation that stays inside the paired DSH Web.
func sameOrigin(_ a: URL, _ b: URL) -> Bool {
  a.scheme == b.scheme && a.host == b.host && a.port == b.port
}
