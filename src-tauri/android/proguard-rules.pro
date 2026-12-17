# Preservar el plugin Android de SiwoCut y sus comandos anotados para Tauri v2
-keepattributes RuntimeVisibleAnnotations
-keep class com.siwocut.editor.SiwoCutAndroidPlugin { *; }
-keep class com.siwocut.editor.ResolveContentUriArgs { *; }
-keep class com.siwocut.editor.CanReadUriArgs { *; }
-keep class com.siwocut.editor.SaveVideoToMediaStoreArgs { *; }
-keep class com.siwocut.editor.SaveTextDocumentArgs { *; }
-keep class com.siwocut.editor.OpenTextDocumentArgs { *; }
-keep class com.siwocut.editor.PickVideoArgs { *; }
-keep @app.tauri.annotation.TauriPlugin class * { *; }
-keep @app.tauri.annotation.InvokeArg class * { *; }
-keepclassmembers class * {
    @app.tauri.annotation.Command <methods>;
    @app.tauri.annotation.ActivityCallback <methods>;
}
