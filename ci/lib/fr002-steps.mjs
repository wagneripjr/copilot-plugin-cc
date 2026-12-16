//status: Draft
import { Given, Then, When } from './feature-runner.mjs';
import { pluginSourceSteps, reviewSteps } from './fr001-steps.mjs';

export const movedTreeSteps = Object.freeze([
  Then(/^the (review|follow-up) ends succeeded with the engine's findings, its report and a warning naming (.+)$/, (dsl, subject, phrase) => dsl.confirmSucceededWithWarning(subject, phrase)),
  Then(/^every form the runtime prints the job in carries the same warning, naming (.+)$/, (dsl, phrase) => dsl.confirmFormsCarrySameWarning(phrase)),
  Then(/^(.+) shows the (review|follow-up) succeeded with the engine's findings and its report, without a warning$/, (dsl, form, subject) => dsl.confirmSucceededWithoutWarning(form, subject)),
  Then(/^the review ends failed with the engine's refusal, word for word, though the engine also wrote a file$/, (dsl) => dsl.confirmFailedWithRefusalThoughMoved()),
]);

export const instructionSteps = Object.freeze([
  Given(/^the caller's instruction holds quotes, a dollar sign, backticks, backslashes and line breaks$/, (dsl) => dsl.giveInstruction()),
  Given(/^the caller's instruction holds no text, handed as (.+)$/, (dsl, form) => dsl.giveNoText(form)),
  Given(/^a finished review (.+) that carried no instruction$/, (dsl, phrase) => dsl.finishedReviewWithoutInstruction(phrase)),
  Given(/^a finished follow-up (.+) that carried no instruction$/, (dsl, phrase) => dsl.finishedFollowUpWithoutInstruction(phrase)),

  When(/^the forwarding subagent's command for a request with an instruction is run through a shell, as its Bash tool would run it$/, (dsl) => dsl.runSubagentInstructionCommand()),

  Then(/^the engine was handed the caller's instruction as the caller wrote it, byte for byte$/, (dsl) => dsl.confirmEngineHandedInstruction()),
  Then(/^both (review|follow-up)s started the engine as plugin 0\.1\.0 did, the one with the caller's instruction apart from that instruction under a heading of its own$/, (dsl, subject) => dsl.confirmInstructionIsOnlyAddition(subject)),
  Then(/^the engine was asked to resume that Copilot session and no other$/, (dsl) => dsl.confirmEngineResumedThatSessionAlone()),
  Then(/^the (review|follow-up) is refused because its instruction is empty$/, (dsl, subject) => dsl.confirmRefusedEmptyInstruction(subject)),
  Then(/^no engine was started for it, though one was for the review before it$/, (dsl) => dsl.confirmNoEngineStartedThoughArmed()),
  Then(/^it names the (\S+) command and every option it takes$/, (dsl, command) => dsl.confirmHelpNamesCommand(command)),
]);

export const instructionSourceSteps = Object.freeze([
  Then(/^its command for a request with an instruction carries the caller's instruction alone$/, (dsl) => dsl.confirmSubagentInstructionCommandCarriesInstructionAlone()),
  Then(/^it is told to close the instruction with a delimiter that no line of the instruction equals$/, (dsl) => dsl.confirmSubagentToldToPickDelimiter()),
]);

export const fr002Steps = Object.freeze([...reviewSteps, ...pluginSourceSteps, ...movedTreeSteps, ...instructionSteps, ...instructionSourceSteps]);
