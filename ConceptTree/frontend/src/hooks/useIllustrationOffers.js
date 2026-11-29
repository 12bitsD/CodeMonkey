import { useCallback } from "react";
import { deepLearnApi } from "../services/deepLearnApi";

const ILLUSTRATION_OFFER = "illustration_offer";
const DALLE_PENDING = "dalle_pending";
const DALLE_IMAGE = "dalle_image";

const markOfferPending = (messages, offerId) =>
  messages.map((message) =>
    message.id === offerId && message.kind === ILLUSTRATION_OFFER
      ? { ...message, kind: DALLE_PENDING, offerContent: message.content }
      : message,
  );

const resolveOfferImage = (messages, offerId, result) =>
  messages.map((message) =>
    message.id === offerId
      ? {
          ...message,
          id: result.id || offerId,
          kind: DALLE_IMAGE,
          content: result.url,
          sourceOfferId: offerId,
        }
      : message,
  );

const rollbackOfferImage = (messages, offerId) =>
  messages.map((message) =>
    message.id === offerId || message.sourceOfferId === offerId
      ? {
          ...message,
          id: offerId,
          kind: ILLUSTRATION_OFFER,
          content: message.offerContent,
        }
      : message,
  );

export function useIllustrationOffers({
  sessionIdRef,
  setMessages,
  setError,
}) {
  const generateIllustration = useCallback(
    async (offerId) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) {
        return;
      }
      setMessages((prev) => markOfferPending(prev, offerId));
      setError(null);
      try {
        const response = await deepLearnApi.generateIllustration(
          sessionId,
          offerId,
        );
        setMessages((prev) =>
          resolveOfferImage(prev, offerId, response.data),
        );
      } catch (illustrationError) {
        setMessages((prev) => rollbackOfferImage(prev, offerId));
        setError(illustrationError.message);
      }
    },
    [sessionIdRef, setError, setMessages],
  );

  return { generateIllustration };
}
