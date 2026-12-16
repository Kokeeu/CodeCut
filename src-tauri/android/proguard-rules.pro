# Preservar el plugin Android de Codecut y sus comandos anotados para Tauri v2
-keepattributes RuntimeVisibleAnnotations
-keep class com.codecut.editor.CodecutAndroidPlugin { *; }
-keep class com.codecut.editor.ResolveContentUriArgs { *; }
-keep class com.codecut.editor.CanReadUriArgs { *; }
-keep class com.codecut.editor.SaveVideoToMediaStoreArgs { *; }
-keep class com.codecut.editor.SaveTextDocumentArgs { *; }
-keep class com.codecut.editor.OpenTextDocumentArgs { *; }
-keep class com.codecut.editor.PickVideoArgs { *; }
-keep @app.tauri.annotation.TauriPlugin class * { *; }
-keep @app.tauri.annotation.InvokeArg class * { *; }
-keepclassmembers class * {
    @app.tauri.annotation.Command <methods>;
    @app.tauri.annotation.ActivityCallback <methods>;
}
