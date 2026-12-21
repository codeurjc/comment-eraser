package es.urjc.demo;

import java.util.List;

// Test program that is compiled and run before and after removing comments
public class Main {
    public static void main(String[] args) {
        var posts = List.of(new Post(1, "Hello // world", "a"), new Post(2, "Bye", "b")); /* data */
        for (Post p : posts) {
            System.out.println(p.summary()); // prints
        }
        int x = 10 /* ten */ - /* minus */ -2; // 10 - (-2)
        System.out.println(x + Post.URL);
    }
}
