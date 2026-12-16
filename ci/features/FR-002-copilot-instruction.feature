#status: Draft
@FR-002
Feature: FR-002 A Copilot review or follow-up takes the caller's instruction and hands it to the engine whole
  A caller can tell Copilot what to verify a target against and how to list what it finds. A review
  or follow-up request may carry that instruction, text the caller writes, and the engine receives it
  with the target exactly as the caller wrote it, whatever characters it holds. It reaches the engine
  under a heading of its own: in a review, after the runtime's request for findings only and before
  the target's context; in a follow-up, after the follow-up's fixed text. The instruction changes
  nothing else of how the engine starts, and a request without one starts the engine as plugin 0.1.0
  did. Plugin 0.1.0 is the release before instructions existed. An instruction with no text is refused
  before any engine starts. The caller hands the instruction to the runtime on standard input, and the
  forwarding subagent passes it there in a here-document whose delimiter is quoted and equals no line
  of the instruction. The forwarding subagent hands an instruction through whole and writes nothing of
  its own into it, and the runtime's help names every command and every option each takes.

  Copilot is FR-001's stand-in in every scenario, and it records the prompt, the arguments and the
  environment it was started with. A request stating a cap of 120 caps the credits its engine run may
  spend at 120. The caller's instruction is new on every run. It holds double and single quotes,
  dollar signs before names, braces and parentheses, backticks, backslashes (one of them ends a line),
  a tab, an empty line, leading and trailing spaces, and characters outside ASCII. Scenarios
  tagged @spawn-free read the plugin as shipped and start nothing. The others start the runtime
  directly, as FR-001's do, except "The forwarding subagent's command for a request with an
  instruction hands it to the engine byte for byte", which runs the forwarding subagent's command
  through a shell, as its definition names it. No scenario starts Claude Code. The subagent's live
  reply is proven outside this suite, by a run through the installed plugin.

  Rule: The engine receives the caller's instruction as the caller wrote it

    # sdlc-scenario: A review's instruction reaches the engine as the caller wrote it, byte for byte
    Scenario: A review's instruction reaches the engine as the caller wrote it, byte for byte
      Given a workspace
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a review of the uncommitted changes is requested
      Then the engine was handed the caller's instruction as the caller wrote it, byte for byte

    # sdlc-scenario: A follow-up's instruction reaches the resumed engine as the caller wrote it, byte for byte
    Scenario: A follow-up's instruction reaches the resumed engine as the caller wrote it, byte for byte
      Given a finished review
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a follow-up on that review's Copilot session is requested
      Then the engine was handed the caller's instruction as the caller wrote it, byte for byte

  Rule: The instruction is the one thing a request adds to how the engine starts

    # sdlc-scenario: A review without the instruction starts the engine as plugin 0.1.0 did, and one with it adds only the caller's instruction under a heading of its own
    Scenario Outline: A review without the instruction starts the engine as plugin 0.1.0 did, and one with it adds only the caller's instruction under a heading of its own
      Given a workspace
      And a finished review <request> that carried no instruction
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a review <request> is requested
      Then both reviews started the engine as plugin 0.1.0 did, the one with the caller's instruction apart from that instruction under a heading of its own

      Examples:
        | request                         |
        | of the uncommitted changes      |
        | of the changes since a base ref |
        | of two named files              |
        | naming a model and an effort    |
        | stating a cap of 120            |

    # sdlc-scenario: A follow-up without the instruction starts the resumed engine as plugin 0.1.0 did, and one with it adds only the caller's instruction under a heading of its own
    Scenario: A follow-up without the instruction starts the resumed engine as plugin 0.1.0 did, and one with it adds only the caller's instruction under a heading of its own
      Given a finished review
      And a finished follow-up on that review's Copilot session that carried no instruction
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a follow-up on that review's Copilot session is requested
      Then both follow-ups started the engine as plugin 0.1.0 did, the one with the caller's instruction apart from that instruction under a heading of its own

    # sdlc-scenario: A review carrying the caller's instruction may read outside its workspace only the directory the caller names
    Scenario: A review carrying the caller's instruction may read outside its workspace only the directory the caller names
      Given a workspace
      And the caller lets the review read a sibling repository
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a review of the uncommitted changes is requested
      Then the engine may read nothing outside the workspace but a sibling repository

    # sdlc-scenario: A follow-up carrying the caller's instruction still resumes the Copilot session it names
    Scenario: A follow-up carrying the caller's instruction still resumes the Copilot session it names
      Given a finished review
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When a follow-up on that review's Copilot session is requested
      Then the engine was asked to resume that Copilot session and no other

  Rule: An instruction with no text is refused before any engine starts

    # sdlc-scenario: A request whose instruction holds no text is refused before any engine starts
    Scenario Outline: A request whose instruction holds no text is refused before any engine starts
      Given a finished review of the uncommitted changes that carried no instruction
      And the caller's instruction holds no text, handed as <no text>
      When <a request> is requested
      Then <the request> is refused because its instruction is empty
      And no engine was started for it, though one was for the review before it

      Examples:
        | a request                                    | the request   | no text            |
        | a review of the uncommitted changes          | the review    | nothing at all     |
        | a review of the uncommitted changes          | the review    | a line break alone |
        | a follow-up on that review's Copilot session | the follow-up | nothing at all     |
        | a follow-up on that review's Copilot session | the follow-up | a line break alone |

  Rule: The forwarding subagent hands the caller's instruction through whole

    @spawn-free
    # sdlc-scenario: The forwarding subagent that hands an instruction through may still use Bash and no other tool
    Scenario: The forwarding subagent that hands an instruction through may still use Bash and no other tool
      When the forwarding subagent's definition is read
      Then it may use Bash and no other tool

    @spawn-free
    # sdlc-scenario: The forwarding subagent's command for a request with an instruction carries the instruction and nothing of its own
    Scenario: The forwarding subagent's command for a request with an instruction carries the instruction and nothing of its own
      When the forwarding subagent's definition is read
      Then its command for a request with an instruction carries the caller's instruction alone

    @spawn-free
    # sdlc-scenario: The forwarding subagent is told to close the instruction with a delimiter no line of it equals
    Scenario: The forwarding subagent is told to close the instruction with a delimiter no line of it equals
      When the forwarding subagent's definition is read
      Then it is told to close the instruction with a delimiter that no line of the instruction equals

    # sdlc-scenario: The forwarding subagent's command for a request with an instruction hands it to the engine byte for byte
    Scenario: The forwarding subagent's command for a request with an instruction hands it to the engine byte for byte
      Given a workspace
      And the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks
      When the forwarding subagent's command for a request with an instruction is run through a shell, as its Bash tool would run it
      Then the engine was handed the caller's instruction as the caller wrote it, byte for byte

  Rule: The runtime's help names its commands

    # sdlc-scenario: The runtime's help names each command and every option it takes, the instruction included
    Scenario Outline: The runtime's help names each command and every option it takes, the instruction included
      When the runtime is asked for its help
      Then it names the <command> command and every option it takes

      Examples:
        | command   |
        | setup     |
        | review    |
        | status    |
        | result    |
        | cancel    |
        | follow-up |
