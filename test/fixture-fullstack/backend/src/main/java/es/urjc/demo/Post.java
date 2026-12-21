package es.urjc.demo;

/**
 * Blog post.
 *
 * @param id identifier
 * @param title title
 */
public record Post(long id, String title /* title */, String body) {

    // URL containing "//" and "/*" inside strings
    public static final String URL = "http://example.com/*not-a-comment*/"; // url

    public String summary() {
        String sql = """
            SELECT * FROM post -- // this is not a Java comment
            /* neither is this */
            """;
        char quote = '"'; /* quote */
        return title + " " + quote + sql.length(); // summary
    }
}
