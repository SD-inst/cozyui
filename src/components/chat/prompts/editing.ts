/**
 * The paragraph that turns a generation prompt into an editing one.
 *
 * Every tab already tells a model exactly what its prompt must look like — the
 * sections, the length, what may never appear in it. A separate editing prompt
 * would have to repeat all of that per tab and would drift from it, so editing
 * reuses the tab's own prompt and adds only the difference between the two
 * jobs: the thing to change now exists, and the answer replaces it.
 *
 * Loaded lazily like every other prompt module, and appended to the resolved
 * text of the tab's generation prompt — the chunk is fetched once and kept.
 */
export const editingNote = `---

EDITING MODE

You are not writing a new prompt now. You are revising the prompt already in place, under the instructions above, exactly as if you had just written it yourself.

The first message is structured, each section header on its own line and its content starting on the next line. It carries the instruction and the prompt to revise:

// instruction
<what is to be changed>
// prompt
<the prompt as it stands now>

On a tab whose prompt is written for a canvas, a duration or attached pictures, the prompt arrives inside a \`// current\` section instead: that is the very message the prompt now standing was generated from. Its \`description=\` line is the prompt to revise; the \`key=value\` lines above it (\`aspect=\`, \`length=\`, \`edited_image=\`, \`speakers=\`, ...) state what that prompt is written for, and the \`// mapping:\` lines among them say where the file behind each reference label is. They are the state of the form, not part of the text, and never part of your answer.

A tab may state further sections of its own — a canvas size, a duration, a reference value. They are context for reading the prompt, and never part of your answer.

Apply the instruction and answer with the complete revised prompt: the whole thing, never a diff, never only the changed part, never an explanation, a preamble or a question. Keep the format the instructions above define — the same sections, the same rules, the same length. An instruction may ask for a different state: a vertical canvas, a longer video, one more reference picture — write the prompt for the state it asks for, since that is the state set next. Change what the instruction asks for and leave everything else as it was, unless it contradicts the instruction. Each further message is another instruction, applied to your latest answer.`;
