package tender

import com.asystemofcells.docket.Cover
import com.asystemofcells.docket.State
import java.nio.file.Files
import java.nio.file.Path

/** Writes a docket as a folder of plain files, a cover to a folder, ready for the bidder to finish, sign and upload. */
class Export(private val desk: Desk) {

    fun write(key: String): Path {
        val tender = desk.find(key)
        val status = desk.status(tender) ?: throw Refused("Start the docket first.")
        val files = tender.docket!!.files
        val base = Files.createDirectories(desk.store.home.resolve("dockets"))
        val name = Store.safeName("${desk.today} ${tender.notice.title.take(60)}").replace('.', ' ').trim()
        val folder = generateSequence(1) { it + 1 }.map { base.resolve(if (it == 1) name else "$name ($it)") }.first { !Files.exists(it) }
        FOLDERS.values.forEach { Files.createDirectories(folder.resolve(it)) }

        status.items.filter { it.state != State.NOT_NEEDED }.forEach { standing ->
            val item = standing.item
            // Its own file for this tender comes before the one kept for every tender.
            val file = files[item.id] ?: standing.paper?.file ?: return@forEach
            val from = desk.store.kept(file) ?: throw Refused("The file for ${item.title} is gone: $file.")
            val to = folder.resolve(FOLDERS.getValue(item.cover)).resolve(Store.safeName("${item.title.replace(Regex("[:/]"), " ").take(50).trim()} - $file"))
            Files.copy(from, to)
        }
        Files.writeString(folder.resolve("Company answers.txt"), desk.company().toText() + "\n")
        Files.writeString(folder.resolve("Start here.txt"), startHere(tender))
        return folder
    }

    internal fun startHere(tender: Tender): String {
        val status = desk.status(tender)!!
        val files = tender.docket!!.files
        val n = tender.notice
        fun titles(state: State) = status.items.filter { it.state == state }.map { it.item.title }
        return buildString {
            appendLine(n.title)
            n.reference?.let { appendLine("Reference: $it") }
            n.issuer?.let { appendLine("Issuer: $it") }
            appendLine("Closes: ${n.closes?.let(::say) ?: "not known. Look it up before anything else."}")
            appendLine("Read from: ${n.seenIn}")
            appendLine()
            appendLine(if (status.readyForTheBidder) "Everything but your own part is here." else "This docket isn't complete.")
            section("Missing", titles(State.MISSING))
            section("Runs out before the tender closes", titles(State.EXPIRES_TOO_SOON))
            section("Not filled or not checked yet", titles(State.TO_CHECK))
            section(
                "Yours to fill, sign or price",
                status.forTheBidder.map { it.item.title + (it.item.onlyIf?.let { c -> " (only if $c)" } ?: "") + if (it.item.id in files) ", file added" else "" },
            )
            appendLine()
            appendLine("Before you upload")
            appendLine("- Compare this list with the tender's own. The tender's list wins.")
            appendLine("- Look for a corrigendum on the portal.")
            appendLine("- Keep every price in the Financial folder. A price in another cover can lose the bid.")
            appendLine("- This app hasn't signed or submitted anything.")
        }
    }

    private fun StringBuilder.section(title: String, lines: List<String>) {
        if (lines.isEmpty()) return
        appendLine()
        appendLine(title)
        lines.forEach { appendLine("- $it") }
    }

    companion object {
        val FOLDERS = mapOf(
            Cover.ELIGIBILITY to "1 Eligibility", Cover.TECHNICAL to "2 Technical", Cover.DECLARATIONS to "3 Declarations", Cover.FINANCIAL to "4 Financial",
        )

        private val DAY = java.time.format.DateTimeFormatter.ofPattern("d MMMM uuuu, h:mm a", java.util.Locale.ENGLISH)

        fun say(at: java.time.LocalDateTime): String = at.format(DAY)
    }
}
