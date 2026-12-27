package tender

import java.awt.Desktop
import java.net.URI
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import kotlin.system.exitProcess

/** Starts the app and opens it in the browser. The one argument it takes is another folder to keep the records in. */
fun main(args: Array<String>) {
    val home = args.firstOrNull()?.let(Path::of) ?: Path.of(System.getProperty("user.home"), "Tender Docket")
    Files.createDirectories(home)
    // Two copies of the app on one folder would write over each other.
    val lock = FileChannel.open(home.resolve(".lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE).tryLock()
    if (lock == null) {
        println("Tender Docket is already open.")
        exitProcess(1)
    }
    val server = Server(Desk(Store(home.toAbsolutePath())), openFolder = { path -> desktop(Desktop.Action.OPEN) { it.open(path.toFile()) } }).start()
    println("Tender Docket is open at ${server.address}")
    println("Your records are in ${home.toAbsolutePath()}. Close this window to stop.")
    desktop(Desktop.Action.BROWSE) { it.browse(URI(server.address)) }
}

private fun desktop(action: Desktop.Action, how: (Desktop) -> Unit) {
    if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(action)) runCatching { how(Desktop.getDesktop()) }
}
