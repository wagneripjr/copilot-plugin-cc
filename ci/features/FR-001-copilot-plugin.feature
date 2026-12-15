#status: Approved
@FR-001
Feature: FR-001 The Copilot plugin reports its setup and version, is told apart, and keeps the runtime rule
  Setup reports what it finds and changes nothing. It learns whether Copilot is signed in from the
  engine's answer to a run that asks for a model no engine offers, which calls no model, and never
  from Copilot's config file, which can name no user while the engine is signed in. It caps that
  run at the engine's minimum of 30 credits, never 300, and starts it as every engine run is
  started, with nothing of the calling session's environment. The forwarding subagent is told apart from the Codex and the Antigravity ones, may
  use Bash alone, and is told to forward a review once and to return the runtime's output
  unchanged. The runtime states the plugin's version and follows hub ADR-014: zero-dependency Node
  modules, every process started as an executable and its arguments, no shell, and nothing needed
  from agentic-sdlc.

  Copilot is a stand-in wherever setup runs, as in the review feature: it answers as a captured
  engine would and records every way it was started. Scenarios tagged @spawn-free read the plugin
  as shipped and start nothing.

  Rule: Setup reports and changes nothing

    # sdlc-scenario: Setup reports Copilot installed, its version, its sign-in state and its Fusion tier
    Scenario Outline: Setup reports Copilot installed, its version, its sign-in state and its Fusion tier
      Given Copilot is installed and <signed in>
      When setup is run
      Then setup reports Copilot installed, the engine's version, <signed in> and the engine's Fusion tier

      Examples:
        | signed in     |
        | signed in     |
        | not signed in |

    # sdlc-scenario: Setup reports no Fusion tier when the engine has none set
    Scenario: Setup reports no Fusion tier when the engine has none set
      Given Copilot is installed and signed in, with no Fusion tier set
      When setup is run
      Then setup reports no Fusion tier

    # sdlc-scenario: Setup asks the engine to change no setting
    Scenario: Setup asks the engine to change no setting
      Given Copilot is installed and not signed in
      When setup is run
      Then setup asked the engine to change no setting

    # sdlc-scenario: Setup reports Copilot missing when it is not installed
    Scenario: Setup reports Copilot missing when it is not installed
      Given Copilot is not installed
      When setup is run
      Then setup reports Copilot not installed

  Rule: Setup learns the sign-in from the engine's answer to a run that calls no model, never from Copilot's config file

    # sdlc-scenario: Setup reports the sign-in the engine answers with, whatever Copilot's config file names
    Scenario Outline: Setup reports the sign-in the engine answers with, whatever Copilot's config file names
      Given Copilot is installed and <signed in>
      And Copilot's config file names <a user>
      When setup is run
      Then setup reports Copilot <signed in>

      Examples:
        | signed in     | a user           |
        | not signed in | a signed-in user |
        | signed in     | no user          |

    # sdlc-scenario: Setup learns the sign-in from a run that calls no model
    Scenario: Setup learns the sign-in from a run that calls no model
      Given Copilot is installed and signed in
      When setup is run
      Then setup's sign-in read called no model

  Rule: Setup starts the engine as every engine run is started

    # sdlc-scenario: Setup starts the engine capped, and with nothing of the calling session's environment
    Scenario Outline: Setup starts the engine capped, and with nothing of the calling session's environment
      Given Copilot is installed and signed in
      When setup is run
      Then setup started the engine <as every engine run is started>

      Examples:
        | as every engine run is started                             |
        | with its sign-in read capped at 30 credits                 |
        | with only operating-system variables on the runtime's list |
        | with no variable the calling session set                   |
        | with the caller's home, search path and Copilot home       |

  Rule: The forwarding subagent is told apart from the Codex and the Antigravity ones

    @spawn-free
    # sdlc-scenario: The forwarding subagent's description names Copilot and reviews, unlike the Codex and the Antigravity ones
    Scenario: The forwarding subagent's description names Copilot and reviews, unlike the Codex and the Antigravity ones
      When the forwarding subagent's description is read
      Then it names Copilot and reviews
      And it differs from the Codex and the Antigravity subagents' descriptions

  Rule: The forwarding subagent only forwards, and returns the runtime's output unchanged

    @spawn-free
    # sdlc-scenario: The forwarding subagent may use Bash and no other tool
    Scenario: The forwarding subagent may use Bash and no other tool
      When the forwarding subagent's definition is read
      Then it may use Bash and no other tool

    @spawn-free
    # sdlc-scenario: The forwarding subagent is told to start one review with the request as given and reply with the runtime's output unchanged
    Scenario: The forwarding subagent is told to start one review with the request as given and reply with the runtime's output unchanged
      When the forwarding subagent's definition is read
      Then it is told to start one review through the runtime with the request as given, and to reply with the runtime's output unchanged

    @spawn-free
    # sdlc-scenario: The forwarding subagent is told to wait out a handed-back review and reply with the result read's output unchanged
    Scenario: The forwarding subagent is told to wait out a handed-back review and reply with the result read's output unchanged
      When the forwarding subagent's definition is read
      Then it is told to wait with the runtime's status read and to reply with the runtime's result read, unchanged

  Rule: The plugin states its version

    # sdlc-scenario: The runtime's version is the one in the plugin's manifest
    Scenario: The runtime's version is the one in the plugin's manifest
      Given the plugin's manifest states a version of its own
      When the runtime is asked for its version
      Then it prints the manifest's version

  Rule: The runtime rule is hub ADR-014's

    @spawn-free
    # sdlc-scenario: The runtime is Node modules that import nothing but Node's own modules and each other
    Scenario: The runtime is Node modules that import nothing but Node's own modules and each other
      When the plugin is read as shipped
      Then its runtime is made only of Node modules that import nothing but Node's own modules and each other

    @spawn-free
    # sdlc-scenario: No runtime file asks for a shell or runs a command line
    Scenario: No runtime file asks for a shell or runs a command line
      When the plugin is read as shipped
      Then no runtime file asks for a shell or runs a command line

    @spawn-free
    # sdlc-scenario: The plugin ships no shell script
    Scenario: The plugin ships no shell script
      When the plugin is read as shipped
      Then the plugin holds no shell script

    @spawn-free
    # sdlc-scenario: The plugin needs nothing from agentic-sdlc
    Scenario: The plugin needs nothing from agentic-sdlc
      When the plugin is read as shipped
      Then no plugin file reaches for agentic-sdlc
