import { describe, expect, it } from "vitest";

import {
  kSampleActivityTabId,
  kSampleCommunicationTabId,
  kSampleInfoTabId,
  kSampleJsonTabId,
  kSampleMessagesTabId,
  kSampleMetdataTabId,
  kSampleSentinelsTabId,
  kSampleTranscriptTabId,
} from "../../constants";

import { selectSampleTab } from "./useSampleTabs";

const allTabs = {
  name: "all optional tabs",
  hasCommunicationTab: true,
  hasSentinelsTab: true,
  hasActivityTab: true,
};
const noOptionalTabs = {
  name: "no optional tabs",
  hasCommunicationTab: false,
  hasSentinelsTab: false,
  hasActivityTab: false,
};

describe("selectSampleTab", () => {
  it.each([
    {
      urlTab: undefined,
      hasNoTranscript: false,
      tabs: allTabs,
      expected: kSampleTranscriptTabId,
    },
    {
      urlTab: undefined,
      hasNoTranscript: true,
      tabs: allTabs,
      expected: kSampleMessagesTabId,
    },
    {
      urlTab: kSampleJsonTabId,
      hasNoTranscript: true,
      tabs: allTabs,
      expected: kSampleJsonTabId,
    },
    {
      urlTab: kSampleMetdataTabId,
      hasNoTranscript: false,
      tabs: allTabs,
      expected: kSampleInfoTabId,
    },
    {
      urlTab: kSampleCommunicationTabId,
      hasNoTranscript: false,
      tabs: allTabs,
      expected: kSampleCommunicationTabId,
    },
    {
      urlTab: kSampleCommunicationTabId,
      hasNoTranscript: false,
      tabs: noOptionalTabs,
      expected: kSampleTranscriptTabId,
    },
    {
      urlTab: kSampleActivityTabId,
      hasNoTranscript: false,
      tabs: allTabs,
      expected: kSampleActivityTabId,
    },
    {
      urlTab: kSampleActivityTabId,
      hasNoTranscript: false,
      tabs: noOptionalTabs,
      expected: kSampleTranscriptTabId,
    },
    {
      urlTab: kSampleSentinelsTabId,
      hasNoTranscript: false,
      tabs: allTabs,
      expected: kSampleSentinelsTabId,
    },
    {
      urlTab: kSampleSentinelsTabId,
      hasNoTranscript: false,
      tabs: noOptionalTabs,
      expected: kSampleInfoTabId,
    },
  ])(
    "URL tab $urlTab, no transcript $hasNoTranscript, $tabs.name: shows $expected",
    ({ urlTab, hasNoTranscript, tabs, expected }) => {
      expect(selectSampleTab(urlTab, hasNoTranscript, tabs)).toBe(expected);
    }
  );
});
