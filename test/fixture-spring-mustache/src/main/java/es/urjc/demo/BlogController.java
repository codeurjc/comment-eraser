package es.urjc.demo;

import java.util.List;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

@Controller
public class BlogController {

    // In-memory posts (a real app would use a repository)
    private final List<Post> posts = List.of(
            new Post(1, "Hello // world", "Text with /* not a comment */ inside"),
            new Post(2, "Second post", "<b>escaped</b>"));

    /**
     * Home page.
     */
    @GetMapping("/")
    public String index(Model model, @RequestParam(required = false) String user) {
        model.addAttribute("posts", posts); /* list */
        model.addAttribute("user", user);
        model.addAttribute("count", posts.size());
        return "index"; // templates/index.html (spring.mustache.suffix=.html)
    }

    public record Post(long id, String title, String body) {
    }
}
