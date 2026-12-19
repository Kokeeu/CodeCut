package com.siwocut.editor

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Log
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.Executors

@InvokeArg
class ResolveContentUriArgs {
    lateinit var uri: String
    lateinit var cacheDir: String
    var maxBytes: Long = 2L * 1024L * 1024L * 1024L
}

@InvokeArg
class CanReadUriArgs {
    lateinit var uri: String
}

@InvokeArg
class SaveVideoToMediaStoreArgs {
    lateinit var sourcePath: String
    lateinit var fileName: String
    var relativeDir: String = "Movies/SiwoCut"
}

@InvokeArg
class SaveTextDocumentArgs {
    var suggestedName: String = "siwocut-project.json"
    var mimeType: String = "application/json"
    lateinit var contents: String
}

@InvokeArg
class OpenTextDocumentArgs {
    var mimeType: String = "application/json"
}

@InvokeArg
class PickVideoArgs {
    var multiple: Boolean = false
}

@TauriPlugin(permissions = [
    Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "exportNotifications")
])
class SiwoCutAndroidPlugin(private val activity: Activity) : Plugin(activity) {
    private val ioExecutor = Executors.newFixedThreadPool(4)

    companion object {
        private const val MAX_PROJECT_TEXT_BYTES = 32L * 1024L * 1024L
        private const val MAX_FILENAME_BYTES = 180
    }

    @Command
    fun beginBackgroundExport(invoke: Invoke) {
        activity.runOnUiThread {
            val prefs = activity.getSharedPreferences("siwocut-export", Context.MODE_PRIVATE)
            if (Build.VERSION.SDK_INT >= 33 &&
                activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                !prefs.getBoolean("notificationsAsked", false)
            ) {
                try {
                    requestPermissionForAlias("exportNotifications", invoke, "startExportService")
                    prefs.edit().putBoolean("notificationsAsked", true).apply()
                    return@runOnUiThread
                } catch (ex: Exception) {
                    Log.w("SiwoCut", "No se pudo pedir el permiso de notificaciones.", ex)
                }
            }
            startExportService(invoke)
        }
    }

    @PermissionCallback
    fun startExportService(invoke: Invoke) {
        val args = invoke.parseArgs(ExportServiceArgs::class.java)
        SiwoCutExportService.start(activity.applicationContext, args.token) { started ->
            invoke.resolve(JSObject().apply { put("started", started) })
        }
    }

    @Command
    fun updateBackgroundExport(invoke: Invoke) {
        val args = invoke.parseArgs(ExportServiceArgs::class.java)
        activity.runOnUiThread {
            SiwoCutExportService.update(args)
            invoke.resolve()
        }
    }

    @Command
    fun prepareRuntime(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val nativeLibDir = activity.applicationInfo.nativeLibraryDir
                val fontsDir = File(activity.filesDir, "fonts").apply { mkdirs() }
                extractBundledFonts(fontsDir)

                val safCacheDir = File(activity.cacheDir, "siwocut-saf-cache").apply { mkdirs() }

                val result = JSObject()
                result.put("nativeLibDir", nativeLibDir)
                result.put("fontsDir", fontsDir.absolutePath)
                result.put("safCacheDir", safCacheDir.absolutePath)
                result.put("apiLevel", Build.VERSION.SDK_INT)
                invoke.resolve(result)
            } catch (ex: Exception) {
                val message = ex.message ?: "No se pudo preparar el entorno nativo de Android."
                Log.e("SiwoCutAndroidPlugin", message, ex)
                invoke.reject(message)
            }
        }
    }

    @Command
    fun resolveContentUri(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(ResolveContentUriArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Argumentos SAF no válidos.")
            return
        }

        ioExecutor.execute {
            try {
                val uri = Uri.parse(args.uri)
                if (uri.scheme != "content") {
                    invoke.reject("Solo se admiten URIs content:// en Android.")
                    return@execute
                }

                try {
                    activity.contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: SecurityException) {
                    // URIs temporales de ACTION_GET_CONTENT no admiten permiso persistente;
                    // el archivo se almacena en la caché SAF confinada para la sesión.
                }

                val meta = queryUriMetadata(uri)
                if (meta.size > 0L && args.maxBytes > 0L && meta.size > args.maxBytes) {
                    invoke.reject("El video seleccionado supera el tamaño máximo permitido (1 GB).")
                    return@execute
                }

                val appCacheRoot = activity.cacheDir.canonicalFile
                val cacheRoot = File(args.cacheDir).canonicalFile
                if (cacheRoot.path != appCacheRoot.path &&
                    !cacheRoot.path.startsWith(appCacheRoot.path + File.separator)
                ) {
                    invoke.reject("Ruta de caché SAF fuera de los límites permitidos.")
                    return@execute
                }
                cacheRoot.mkdirs()

                val uriDir = File(cacheRoot, sha256Prefix(args.uri)).canonicalFile
                if (!uriDir.path.startsWith(cacheRoot.path + File.separator)) {
                    invoke.reject("Ruta de caché SAF fuera de los límites permitidos.")
                    return@execute
                }
                uriDir.mkdirs()

                val safeName = sanitizeFilename(meta.displayName)
                val targetFile = File(uriDir, safeName).canonicalFile
                if (!targetFile.path.startsWith(uriDir.path + File.separator)) {
                    invoke.reject("Ruta de caché SAF fuera de los límites permitidos.")
                    return@execute
                }

                val canReuse = targetFile.isFile &&
                    targetFile.length() > 0L &&
                    (meta.size <= 0L || targetFile.length() == meta.size) &&
                    (meta.mtimeMs == null || kotlin.math.abs(targetFile.lastModified() - meta.mtimeMs) < 2000L)

                var finalSize = if (canReuse) targetFile.length() else 0L
                if (canReuse) {
                    uriDir.setLastModified(System.currentTimeMillis())
                } else {
                    val tempFile = File(uriDir, "$safeName.${System.nanoTime()}.tmp")
                    try {
                        val input = activity.contentResolver.openInputStream(uri)
                            ?: throw IllegalStateException("No se pudo abrir el video desde la galería.")
                        var written = 0L
                        input.use { stream ->
                            FileOutputStream(tempFile).use { output ->
                                val buffer = ByteArray(128 * 1024)
                                while (true) {
                                    val read = stream.read(buffer)
                                    if (read <= 0) break
                                    written += read
                                    if (args.maxBytes > 0L && written > args.maxBytes) {
                                        throw IllegalArgumentException(
                                            "El video seleccionado supera el tamaño máximo permitido (1 GB)."
                                        )
                                    }
                                    output.write(buffer, 0, read)
                                }
                                output.flush()
                            }
                        }
                        if (written <= 0L) {
                            throw IllegalStateException("El video seleccionado está vacío.")
                        }
                        if (meta.mtimeMs != null && meta.mtimeMs > 0L) {
                            tempFile.setLastModified(meta.mtimeMs)
                        }
                        if (!tempFile.renameTo(targetFile)) {
                            tempFile.copyTo(targetFile, overwrite = true)
                            tempFile.delete()
                        }
                        uriDir.setLastModified(System.currentTimeMillis())
                        finalSize = written
                    } catch (copyEx: Exception) {
                        tempFile.delete()
                        throw copyEx
                    }
                }

                val result = JSObject()
                result.put("localPath", targetFile.absolutePath)
                result.put("displayName", safeName)
                result.put("sourceUri", args.uri)
                result.put("size", finalSize)
                if (meta.mtimeMs != null) {
                    result.put("mtimeMs", meta.mtimeMs)
                }
                invoke.resolve(result)
            } catch (ex: Exception) {
                val message = ex.message ?: "No se pudo importar el video desde la galería."
                Log.e("SiwoCutAndroidPlugin", message, ex)
                invoke.reject(message)
            }
        }
    }

    @Command
    fun canReadContentUri(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(CanReadUriArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Argumentos SAF no válidos.")
            return
        }

        ioExecutor.execute {
            val readable = try {
                val uri = Uri.parse(args.uri)
                uri.scheme == "content" &&
                    activity.contentResolver.openAssetFileDescriptor(uri, "r")?.use { true } == true
            } catch (_: Exception) {
                false
            }
            val result = JSObject()
            result.put("readable", readable)
            invoke.resolve(result)
        }
    }

    @Command
    fun saveVideoToMediaStore(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(SaveVideoToMediaStoreArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Argumentos de exportación no válidos.")
            return
        }

        ioExecutor.execute {
            try {
                val appCacheRoot = activity.cacheDir.canonicalFile
                val sourceFile = File(args.sourcePath).canonicalFile
                if (!sourceFile.path.startsWith(appCacheRoot.path + File.separator) ||
                    !sourceFile.isFile ||
                    !sourceFile.canRead()
                ) {
                    invoke.reject("El video exportado ya no está disponible.")
                    return@execute
                }
                val safeName = ensureMp4Extension(sanitizeFilename(args.fileName))
                val relativeDir = sanitizeRelativeMoviesDir(args.relativeDir)

                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    invoke.reject("Guardar en Movies/SiwoCut requiere Android 10 (API 29) o superior.")
                    return@execute
                }

                val resolver = activity.contentResolver
                val collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, safeName)
                    put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                    put(MediaStore.Video.Media.RELATIVE_PATH, relativeDir)
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }

                val insertedUri = resolver.insert(collection, values)
                    ?: throw IllegalStateException("Android no permitió crear el archivo en $relativeDir.")

                try {
                    val output = resolver.openOutputStream(insertedUri)
                        ?: throw IllegalStateException("No se pudo escribir el video en MediaStore.")
                    output.use { dest ->
                        FileInputStream(sourceFile).use { src ->
                            val buffer = ByteArray(128 * 1024)
                            while (true) {
                                val read = src.read(buffer)
                                if (read <= 0) break
                                dest.write(buffer, 0, read)
                            }
                            dest.flush()
                        }
                    }

                    val finalizeValues = ContentValues().apply {
                        put(MediaStore.Video.Media.IS_PENDING, 0)
                    }
                    if (resolver.update(insertedUri, finalizeValues, null, null) == 0) {
                        throw IllegalStateException("Android no pudo publicar el video en la galería.")
                    }
                } catch (writeEx: Exception) {
                    runCatching { resolver.delete(insertedUri, null, null) }
                    throw writeEx
                }

                val result = JSObject()
                result.put("contentUri", insertedUri.toString())
                result.put("displayPath", "$relativeDir/$safeName")
                invoke.resolve(result)
            } catch (ex: Exception) {
                val message = ex.message ?: "No se pudo guardar el video en Movies/SiwoCut."
                Log.e("SiwoCutAndroidPlugin", message, ex)
                invoke.reject(message)
            }
        }
    }

    @Command
    fun saveTextDocument(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SaveTextDocumentArgs::class.java)
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = args.mimeType
                putExtra(Intent.EXTRA_TITLE, sanitizeFilename(args.suggestedName))
            }
            startActivityForResult(invoke, intent, "saveTextDocumentResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "No se pudo abrir el diálogo para guardar el proyecto.")
        }
    }

    @ActivityCallback
    fun saveTextDocumentResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            val out = JSObject()
            out.put("cancelled", true)
            invoke.resolve(out)
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            val out = JSObject()
            out.put("cancelled", true)
            invoke.resolve(out)
            return
        }
        val args = try {
            invoke.parseArgs(SaveTextDocumentArgs::class.java)
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "Contenido de proyecto no válido.")
            return
        }
        ioExecutor.execute {
            try {
                val output = try {
                    activity.contentResolver.openOutputStream(uri, "wt")
                } catch (_: Exception) {
                    null
                }
                    ?: activity.contentResolver.openOutputStream(uri)
                    ?: throw IllegalStateException("No se pudo abrir el archivo seleccionado.")
                output.use { stream ->
                    stream.write(args.contents.toByteArray(Charsets.UTF_8))
                    stream.flush()
                }
                val out = JSObject()
                out.put("cancelled", false)
                out.put("uri", uri.toString())
                invoke.resolve(out)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "No se pudo guardar el proyecto.")
            }
        }
    }

    @Command
    fun openTextDocument(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(OpenTextDocumentArgs::class.java)
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(
                    Intent.EXTRA_MIME_TYPES,
                    arrayOf(args.mimeType, "text/plain", "application/octet-stream")
                )
            }
            startActivityForResult(invoke, intent, "openTextDocumentResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "No se pudo abrir el selector de proyectos.")
        }
    }

    @ActivityCallback
    fun openTextDocumentResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            val out = JSObject()
            out.put("cancelled", true)
            invoke.resolve(out)
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            val out = JSObject()
            out.put("cancelled", true)
            invoke.resolve(out)
            return
        }
        ioExecutor.execute {
            try {
                val meta = queryUriMetadata(uri, "proyecto.json")
                if (meta.size > 0L && meta.size > MAX_PROJECT_TEXT_BYTES) {
                    invoke.reject("El archivo de proyecto supera el tamaño máximo permitido.")
                    return@execute
                }
                val input = activity.contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("No se pudo leer el archivo de proyecto.")
                val text = input.use { stream ->
                    val outBytes = ByteArrayOutputStream()
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = stream.read(buffer)
                        if (read <= 0) break
                        total += read
                        if (total > MAX_PROJECT_TEXT_BYTES) {
                            throw IllegalArgumentException(
                                "El archivo de proyecto supera el tamaño máximo permitido."
                            )
                        }
                        outBytes.write(buffer, 0, read)
                    }
                    outBytes.toString(Charsets.UTF_8.name())
                }
                val out = JSObject()
                out.put("cancelled", false)
                out.put("name", meta.displayName)
                out.put("contents", text)
                invoke.resolve(out)
            } catch (ex: Exception) {
                invoke.reject(ex.message ?: "No se pudo leer el archivo de proyecto.")
            }
        }
    }

    @Command
    fun pickVideo(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(PickVideoArgs::class.java)
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "video/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "pickVideoResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "No se pudo abrir el selector de videos.")
        }
    }

    @Command
    fun pickAudio(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(PickVideoArgs::class.java)
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "audio/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "pickVideoResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "No se pudo abrir el selector de audio.")
        }
    }

    @Command
    fun pickImage(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(PickVideoArgs::class.java)
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "image/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "pickVideoResult")
        } catch (ex: Exception) {
            invoke.reject(ex.message ?: "No se pudo abrir el selector de imágenes.")
        }
    }

    @ActivityCallback
    fun pickVideoResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            val out = JSObject()
            out.put("cancelled", true)
            invoke.resolve(out)
            return
        }
        val data = result.data
        val uris = mutableListOf<String>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.toString()?.let { uris.add(it) }
            }
        } else {
            data?.data?.toString()?.let { uris.add(it) }
        }
        val uriArray = JSArray()
        for (item in uris) {
            uriArray.put(item)
        }
        val out = JSObject()
        out.put("cancelled", uris.isEmpty())
        out.put("uris", uriArray)
        invoke.resolve(out)
    }

    private data class UriMetadata(
        val displayName: String,
        val size: Long,
        val mtimeMs: Long?
    )

    private fun queryUriMetadata(uri: Uri, defaultName: String = "video.mp4"): UriMetadata {
        var displayName = defaultName
        var size = -1L
        var mtimeMs: Long? = null
        val projection = arrayOf(
            OpenableColumns.DISPLAY_NAME,
            OpenableColumns.SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
        )
        try {
            activity.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                        val candidate = cursor.getString(nameIdx)
                        if (!candidate.isNullOrBlank()) displayName = candidate
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        size = cursor.getLong(sizeIdx)
                    }
                    val mtimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                    if (mtimeIdx >= 0 && !cursor.isNull(mtimeIdx)) {
                        mtimeMs = cursor.getLong(mtimeIdx)
                    }
                }
            }
        } catch (_: Exception) {
            // Algunos proveedores no exponen COLUMN_LAST_MODIFIED; reintentar con OpenableColumns.
            try {
                activity.contentResolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                            val candidate = cursor.getString(nameIdx)
                            if (!candidate.isNullOrBlank()) displayName = candidate
                        }
                        val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                            size = cursor.getLong(sizeIdx)
                        }
                    }
                }
            } catch (_: Exception) {
                // Usar valores por defecto seguros.
            }
        }
        return UriMetadata(displayName, size, mtimeMs)
    }

    private fun extractBundledFonts(targetDir: File) {
        val assetManager = activity.assets
        val candidatePrefixes = listOf("assets/fonts", "_up_/assets/fonts", "fonts")
        for (prefix in candidatePrefixes) {
            val entries = try {
                assetManager.list(prefix)
            } catch (_: Exception) {
                null
            } ?: continue
            val ttfEntries = entries.filter { it.endsWith(".ttf", ignoreCase = true) }
            if (ttfEntries.isEmpty()) continue
            for (name in ttfEntries) {
                val safeName = sanitizeFilename(name)
                val outFile = File(targetDir, safeName)
                if (outFile.isFile && outFile.length() > 0L) continue
                val tempFile = File(targetDir, "$safeName.${System.nanoTime()}.tmp")
                try {
                    assetManager.open("$prefix/$name").use { input ->
                        FileOutputStream(tempFile).use { output ->
                            input.copyTo(output)
                            output.flush()
                        }
                    }
                    if (!tempFile.renameTo(outFile)) {
                        tempFile.copyTo(outFile, overwrite = true)
                        tempFile.delete()
                    }
                } catch (ex: Exception) {
                    tempFile.delete()
                    throw ex
                }
            }
            return
        }
    }

    private fun sha256Prefix(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
        return digest.take(16).joinToString("") { "%02x".format(it) }
    }

    private fun truncateUtf8Bytes(text: String, maxBytes: Int): String {
        if (text.toByteArray(Charsets.UTF_8).size <= maxBytes) return text
        val builder = StringBuilder()
        var used = 0
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            val charCount = Character.charCount(cp)
            val piece = text.substring(i, i + charCount)
            val pieceBytes = piece.toByteArray(Charsets.UTF_8).size
            if (used + pieceBytes > maxBytes) break
            builder.append(piece)
            used += pieceBytes
            i += charCount
        }
        return builder.toString()
    }

    private fun splitSafeExtension(name: String): Pair<String, String> {
        val dot = name.lastIndexOf('.')
        if (dot <= 0 || dot >= name.length - 1) return name to ""
        val ext = name.substring(dot + 1)
        val isSafeExt = ext.length in 1..8 && ext.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' }
        return if (isSafeExt) {
            name.substring(0, dot) to name.substring(dot)
        } else {
            name to ""
        }
    }

    private fun sanitizeFilename(raw: String): String {
        val base = raw.substringAfterLast('/').substringAfterLast('\\').trim()
        val cleaned = base.replace(Regex("[\\x00-\\x1F/:*?\"<>|\\\\]"), "_").trim('.', ' ')
        if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") return "video.mp4"
        val (stem, ext) = splitSafeExtension(cleaned)
        val stemBudget = (MAX_FILENAME_BYTES - ext.toByteArray(Charsets.UTF_8).size).coerceAtLeast(16)
        val truncatedStem = truncateUtf8Bytes(stem, stemBudget).trim('.', ' ')
        return if (truncatedStem.isEmpty()) {
            if (ext.isEmpty()) "video.mp4" else "video$ext"
        } else {
            "$truncatedStem$ext"
        }
    }

    private fun ensureMp4Extension(name: String): String {
        if (name.endsWith(".mp4", ignoreCase = true)) return name
        val stem = truncateUtf8Bytes(name, MAX_FILENAME_BYTES - 4).trim('.', ' ')
        return if (stem.isEmpty()) "video.mp4" else "$stem.mp4"
    }

    private fun sanitizeRelativeMoviesDir(raw: String): String {
        val normalized = raw.trim().replace('\\', '/').trim('/')
        val segments = normalized.split('/')
        val validSegments = segments.size >= 2 &&
            segments[0] == Environment.DIRECTORY_MOVIES &&
            segments.all { seg ->
                seg.isNotEmpty() &&
                    seg != "." &&
                    seg != ".." &&
                    seg.none { it.code < 0x20 || it == '\u007F' }
            }
        return if (validSegments) normalized else "${Environment.DIRECTORY_MOVIES}/SiwoCut"
    }
}
