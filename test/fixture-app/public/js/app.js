'use strict';
/**
 * Client code
 * @param {string} s
 */
function greet(s) {
  return `Hello ${s} // not a comment`; // greeting
}
document.addEventListener('DOMContentLoaded', () => console.log(greet('world'))); /* ready */
