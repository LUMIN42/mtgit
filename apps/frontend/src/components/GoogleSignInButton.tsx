import React, {useState} from "react";
import {Button, Center, Divider, Modal, Stack, Text} from "@mantine/core";
import {notifications} from "@mantine/notifications";
import {GoogleLogin, GoogleOAuthProvider} from "@react-oauth/google";
import {trpcHooks} from "../trpcClient.ts";

/**
 * @returns the Google client id configured on the server, or null/undefined when Google sign-in is off.
 */
function useGoogleClientId() {
  return trpcHooks.auth.config.useQuery(undefined, {staleTime: Infinity}).data?.googleClientId;
}

/**
 * Google's own button; hands the ID token it gets from Google to onCredential.
 */
function GoogleCredentialButton({clientId, onCredential, onError}: {
  clientId: string;
  onCredential: (credential: string) => void;
  onError: () => void;
}) {
  return (
    <GoogleOAuthProvider clientId={clientId}>
      <Center>
        <GoogleLogin
          text="continue_with"
          onSuccess={({credential}) => credential ? onCredential(credential) : onError()}
          onError={onError}
        />
      </Center>
    </GoogleOAuthProvider>
  );
}

/**
 * "Continue with Google" for the login and register screens: signs in, creating the account on first use.
 * Renders nothing when Google sign-in is not configured.
 */
export function GoogleSignInButton() {
  const clientId = useGoogleClientId();
  const utils = trpcHooks.useUtils();
  const [error, setError] = useState("");

  const googleLogin = trpcHooks.auth.loginWithGoogle.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
    },
    onError: () => setError("Google sign-in failed")
  });

  if (!clientId) {
    return null;
  }

  return (
    <Stack gap="xs">
      <Divider label="or" labelPosition="center"/>
      <GoogleCredentialButton
        clientId={clientId}
        onCredential={credential => {
          setError("");
          googleLogin.mutate({credential});
        }}
        onError={() => setError("Google sign-in failed")}
      />
      {error && <Text c="red" ta="center">{error}</Text>}
    </Stack>
  );
}

/**
 * Header action letting a logged-in user without a linked Google account link one,
 * so they can also sign in with Google. Renders nothing once linked or when Google sign-in is off.
 */
export function LinkGoogleButton({googleLinked}: {googleLinked: boolean}) {
  const clientId = useGoogleClientId();
  const utils = trpcHooks.useUtils();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");

  const link = trpcHooks.auth.linkGoogle.useMutation({
    onSuccess: async () => {
      setOpened(false);
      notifications.show({message: "Google account linked. You can now sign in with Google."});
      await utils.auth.me.invalidate();
    },
    onError: e => setError(e.data?.httpStatus === 409 ? e.message : "Linking the Google account failed")
  });

  if (!clientId || googleLinked) {
    return null;
  }

  return (
    <>
      <Button variant="subtle" size="xs" onClick={() => {
        setError("");
        setOpened(true);
      }}>
        Link Google account
      </Button>

      <Modal opened={opened} onClose={() => setOpened(false)} title="Link Google account" centered>
        <Stack>
          <Text size="sm">
            After linking, you can sign in to this account with Google as well as with your password.
          </Text>
          <GoogleCredentialButton
            clientId={clientId}
            onCredential={credential => {
              setError("");
              link.mutate({credential});
            }}
            onError={() => setError("Linking the Google account failed")}
          />
          {error && <Text c="red" ta="center">{error}</Text>}
        </Stack>
      </Modal>
    </>
  );
}
