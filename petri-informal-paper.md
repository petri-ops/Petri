# Petri: An Agent That Lives on Your Machine

*A short, informal paper*

## 1. Why this matters

Most AI assistants today live in the cloud. You type a question, it travels to a server somewhere, a model answers, and the answer comes back. That's convenient, but it hides a quiet trade: your data, your tasks, and the whole chain of reasoning happen on someone else's computer. You don't really see what happened, and you can't easily check it later. We think there's another way.

## 2. What Petri is

Petri (also called GeWu) is a general-purpose agent that runs on your own machine. Not a thin client, not a wrapper around a cloud API — the reasoning loop, the tools, the memory, the whole thing stays with you. Turn off your Wi-Fi and it still works. That's the first idea: local sovereignty. Your work is yours.

## 3. Trust you can check

The second idea is that being trustworthy shouldn't be a matter of faith. Every step Petri takes — which tool it called, what it read, what it changed — is recorded and can be traced back. We call this "evidence self-proof": instead of asking you to believe the agent did the right thing, we hand you the receipts. If something goes wrong, you can look. That changes how much weight you're willing to put on a system.

## 4. Goals in, artifacts out

Using Petri is deliberately simple. You give it a goal, not a step-by-step script. It uses tools the way you'd use your hands — reading files, running commands, calling services — and it finishes when a real artifact exists: a report, a result, a changed project. Not a chat that vanishes when you close the window.

## 5. Skills, not baggage

Petri isn't born knowing everything. Domain abilities, like bioinformatics analysis, come from optional packages you install only when you need them. It's a general agent that can pick up new tools, rather than a fixed app pretending to be flexible.

## 6. Where we are

This is still a research prototype, developed in the open. We don't claim it's finished. What we do claim is that the direction is worth exploring: an agent that respects where it runs, shows its work, and hands you something real.
