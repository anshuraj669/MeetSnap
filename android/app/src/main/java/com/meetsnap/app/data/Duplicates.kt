package com.meetsnap.app.data

// Duplicate detection, with the same rules as the web app (src/store.ts, findDuplicate).
// Same person: same email, same phone number, or same name at the same company.
// Same company: same company website/email domain (not a free mail provider), or the same company name.

data class Duplicate(val lead: Lead, val kind: Kind, val why: String) {
    enum class Kind { PERSON, COMPANY }
}

private val FREE_MAIL = setOf(
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "msn.com",
    "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "yandex.com", "gmx.com", "mail.com", "rediffmail.com",
)
private val COMPANY_SUFFIX = Regex("""\b(inc|incorporated|ltd|limited|llc|llp|plc|pvt|private|corp|corporation|co|company|gmbh|ag|sa|bv)\b\.?""")
private val NON_WORD = Regex("""[^\p{L}\p{N}]+""")
private val SPACES = Regex("""\s+""")

private fun words(s: String) = s.lowercase().replace(NON_WORD, " ").trim()
private fun companyKey(s: String) = words(s).replace(COMPANY_SUFFIX, "").replace(SPACES, "")
private fun nameKey(s: String) = words(s).replace(SPACES, "")
private fun emailKey(s: String) = s.trim().lowercase()

/** The last 10 digits, so +91 98765 43210 and 098765-43210 match. Too short to be a phone number: no key. */
private fun phoneKey(s: String): String {
    val d = s.filter { it.isDigit() }
    return if (d.length >= 7) d.takeLast(10) else ""
}

/** The company's own domain, from the website or a work email; free mail providers don't count. */
private fun domainKey(c: Contact): String {
    val fromSite = c.website.trim().lowercase().replace(Regex("^[a-z]+://"), "").split('/', '?', '#').first().removePrefix("www.")
    val fromEmail = emailKey(c.email).substringAfter('@', "")
    val d = fromSite.ifEmpty { fromEmail }
    return if ('.' in d && d !in FREE_MAIL) d else ""
}

/**
 * The lead this contact most likely duplicates: the same person first (so nobody emails them twice),
 * otherwise someone else at the same company (so two reps don't chase the same account).
 */
fun findDuplicate(leads: List<Lead>, c: Contact): Duplicate? {
    val email = emailKey(c.email); val phone = phoneKey(c.phone); val name = nameKey(c.name)
    val company = companyKey(c.company); val domain = domainKey(c)
    for (l in leads) {
        val o = l.contact
        if (email.isNotEmpty() && emailKey(o.email) == email) return Duplicate(l, Duplicate.Kind.PERSON, "same email")
        if (phone.isNotEmpty() && phoneKey(o.phone) == phone) return Duplicate(l, Duplicate.Kind.PERSON, "same phone number")
        if (name.isNotEmpty() && company.isNotEmpty() && nameKey(o.name) == name && companyKey(o.company) == company)
            return Duplicate(l, Duplicate.Kind.PERSON, "same name and company")
    }
    for (l in leads) {
        if (domain.isNotEmpty() && domainKey(l.contact) == domain) return Duplicate(l, Duplicate.Kind.COMPANY, "same company domain")
        if (company.isNotEmpty() && companyKey(l.contact.company) == company) return Duplicate(l, Duplicate.Kind.COMPANY, "same company name")
    }
    return null
}
