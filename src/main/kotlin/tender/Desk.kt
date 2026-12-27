package tender

import com.asystemofcells.docket.Checklist
import com.asystemofcells.docket.Cover
import com.asystemofcells.docket.Dockets
import com.asystemofcells.docket.DocketStatus
import com.asystemofcells.docket.Item
import com.asystemofcells.docket.ItemKind
import com.asystemofcells.docket.Matcher
import com.asystemofcells.docket.Opportunity
import com.asystemofcells.docket.OpportunityBook
import com.asystemofcells.docket.Paper
import com.asystemofcells.docket.WatchRule
import com.asystemofcells.form.Checked
import com.asystemofcells.form.FilledForm
import com.asystemofcells.form.Values
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** Something the person has to put right. [message] is for them to read. */
class Refused(override val message: String) : RuntimeException(message)

/** What a person can do in the app. */
class Desk(val store: Store, private val clock: () -> LocalDate = LocalDate::now) {
    val today: LocalDate get() = clock()
    val records: Records get() = store.records

    // Tenders

    /** Adds what came in, and says what that did. */
    fun take(came: Came): String {
        if (came.problem != null) throw Refused(came.problem)
        var say = ""
        store.change { r ->
            val known = r.tenders.associateBy { it.notice.key }
            val added = OpportunityBook(r.tenders.map { it.notice }).add(came.notices)
            val changes = added.changed.mapKeys { it.key.key }
            say = listOfNotNull(
                added.new.size.takeIf { it > 0 }?.let { "$it new" },
                added.changed.size.takeIf { it > 0 }?.let { "$it changed" },
            ).joinToString(", ").ifEmpty { "Nothing new" }
            r.copy(
                tenders = added.book.all.map { notice ->
                    val old = known[notice.key] ?: return@map Tender(notice)
                    val fresh = changes[notice.key].orEmpty()
                    // A changed tender comes back into view, even one that was put away.
                    old.copy(notice = notice, changes = old.changes + fresh, hidden = old.hidden && fresh.isEmpty())
                },
            )
        }
        return say
    }

    /** Saves a tender that the person typed or put right. [oldKey] is the one it replaces, or null for a new one. */
    fun save(oldKey: String?, title: String, reference: String, issuer: String, place: String, value: String, closes: String) {
        if (title.isBlank()) throw Refused("A tender needs a title.")
        val amount = value.takeIf { it.isNotBlank() }?.let { Values.money(it)?.toBigDecimal() ?: throw Refused("The value should be an amount in rupees.") }
        val until = closes.takeIf { it.isNotBlank() }?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() ?: throw Refused("The closing date can't be read.") }
        store.change { r ->
            val old = oldKey?.let { key -> r.tenders.firstOrNull { it.notice.key == key } ?: throw Refused("That tender isn't here any more.") }
            val notice = (old?.notice ?: Opportunity(title, seenIn = "typed in")).copy(
                title = title.trim(), reference = reference.trim().ifEmpty { null }, issuer = issuer.trim().ifEmpty { null }, place = place.trim().ifEmpty { null },
                value = amount, closes = until,
            )
            if (r.tenders.any { it !== old && it.notice.key == notice.key }) throw Refused("That tender is already here.")
            val tender = old?.copy(notice = notice) ?: Tender(notice)
            r.copy(tenders = if (old == null) r.tenders + tender else r.tenders.map { if (it === old) tender else it })
        }
    }

    fun hide(key: String, hidden: Boolean) = tender(key) { it.copy(hidden = hidden) }

    fun fit(tender: Tender) = Matcher.check(tender.notice, records.rule, today)

    fun daysLeft(tender: Tender): Long? = tender.notice.closes?.let { ChronoUnit.DAYS.between(today, it.toLocalDate()) }

    fun setRule(rule: WatchRule) {
        if (rule.from != null && rule.upTo != null && rule.from!! > rule.upTo!!) throw Refused("The lowest value is above the highest.")
        store.change { it.copy(rule = rule) }
    }

    // Company

    fun company(): FilledForm = FilledForm.from(COMPANY) { records.company[it] }

    /** Saves company answers. A blank one is removed. Nothing is saved while any of them is wrong. */
    fun saveCompany(answers: Map<String, String>) {
        val good = linkedMapOf<String, String>()
        val wrong = mutableListOf<String>()
        answers.forEach { (id, raw) ->
            val field = COMPANY.field(id) ?: return@forEach
            if (raw.isBlank()) return@forEach
            when (val checked = Values.check(field, raw)) {
                is Checked.Good -> good[id] = checked.value
                is Checked.Bad -> wrong += checked.reason
            }
        }
        if (wrong.isNotEmpty()) throw Refused(wrong.joinToString(" "))
        store.change { it.copy(company = it.company - answers.keys + good) }
    }

    fun addPaper(kind: String, title: String, file: String, validUntil: String) {
        val until = validUntil.takeIf { it.isNotBlank() }?.let { runCatching { LocalDate.parse(it) }.getOrNull() ?: throw Refused("The expiry date can't be read.") }
        if (store.kept(file) == null) throw Refused("Choose the file first.")
        if (kind.isBlank()) throw Refused("Say what kind of paper it is.")
        store.change { it.copy(papers = it.papers + Paper(kind, title.ifBlank { file }, file, until)) }
    }

    /** Takes a paper off the list. Its file stays in the app's folder. */
    fun dropPaper(file: String) = store.change { it.copy(papers = it.papers.filter { p -> p.file != file }) }

    // Dockets

    fun start(key: String) = tender(key) { if (it.docket == null) it.copy(docket = Docket()) else it }

    /** The usual items and the person's own, as one list. */
    fun checklist(docket: Docket): Checklist = Dockets.INDIA_SERVICES.let { usual ->
        usual.copy(items = usual.items + docket.own.map { Item(ownId(it), it, Cover.TECHNICAL, ItemKind.FORM) })
    }

    fun status(tender: Tender): DocketStatus? = tender.docket?.let { d ->
        Dockets.status(checklist(d), records.papers, tender.notice.closes?.toLocalDate() ?: today, d.checked, d.notNeeded)
    }

    fun setNeeded(key: String, item: String, needed: Boolean) = docket(key) { it.copy(notNeeded = if (needed) it.notNeeded - item else it.notNeeded + item) }

    fun setChecked(key: String, item: String, checked: Boolean) = docket(key) {
        if (checked && item !in it.files) throw Refused("Add the filled form first.")
        it.copy(checked = if (checked) it.checked + item else it.checked - item)
    }

    fun addOwn(key: String, title: String) {
        if (title.isBlank()) throw Refused("Say what the tender asks for.")
        docket(key) { if (title.trim() in it.own) it else it.copy(own = it.own + title.trim()) }
    }

    fun dropOwn(key: String, title: String) = docket(key) { it.copy(own = it.own - title, checked = it.checked - ownId(title), files = it.files - ownId(title)) }

    /** Puts a file with an item. One that was checked has to be checked again, since the file is another now. */
    fun attach(key: String, item: String, file: String) {
        if (store.kept(file) == null) throw Refused("That file isn't here.")
        docket(key) { d ->
            if (checklist(d).items.none { it.id == item }) throw Refused("The docket has no such item.")
            d.copy(files = d.files + (item to file), checked = d.checked - item)
        }
    }

    fun detach(key: String, item: String) = docket(key) { it.copy(files = it.files - item, checked = it.checked - item) }

    private fun docket(key: String, how: (Docket) -> Docket) = tender(key) { it.copy(docket = how(it.docket ?: Docket())) }

    private fun tender(key: String, how: (Tender) -> Tender) {
        store.change { r ->
            if (r.tenders.none { it.notice.key == key }) throw Refused("That tender isn't here any more.")
            r.copy(tenders = r.tenders.map { if (it.notice.key == key) how(it) else it })
        }
    }

    fun find(key: String): Tender = records.tenders.firstOrNull { it.notice.key == key } ?: throw Refused("That tender isn't here any more.")

    companion object {
        fun ownId(title: String) = "own:$title"
    }
}
