import { installPopoverStub } from "@tsmono/react/testing";

// A list's column filters open in a popover, which jsdom has no API for.
installPopoverStub();
