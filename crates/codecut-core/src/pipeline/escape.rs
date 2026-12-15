pub fn escape_filter_path(path: &str) -> String {
    path.replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "'\\''")
}

pub fn escape_filter_path_quoted(path: &str) -> String {
    path.replace('\\', "/").replace('\'', "'\\''")
}

pub fn escape_drawtext_string(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('\'', "\\'")
        .replace(':', "\\:")
        .replace(',', "\\,")
        .replace('%', "\\%")
        .replace('[', "\\[")
        .replace(']', "\\]")
        .replace(';', "\\;")
}

pub fn escape_drawtext_expr(expr: &str) -> String {
    expr.replace('\\', "\\\\")
        .replace(',', "\\,")
        .replace(';', "\\;")
        .replace('[', "\\[")
        .replace(']', "\\]")
}
