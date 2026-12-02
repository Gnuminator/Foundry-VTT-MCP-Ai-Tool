### Orange Pi

- **Installing a new Foundry build works on the Docker stack:** stage 3 now stops the Foundry container, swaps the program folder, starts the container again and waits for it to be healthy, and puts the old program back when Foundry does not come up. It no longer refuses on a Pi that runs as containers, never turns `foundry.service` on there, and needs no host Node. On a Pi with systemd units the stage is unchanged.
